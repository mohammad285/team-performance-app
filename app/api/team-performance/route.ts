import { NextRequest, NextResponse } from 'next/server'
import Redis from 'ioredis'
import {
  TEAM_MEMBERS, getMemberById, normalizeStatus,
  STATUS_CURRENT_OWNER, STATUS_SLA_HOURS,
  type Role, type TeamMember,
} from '@/lib/team-config'

const redis = new Redis(process.env.REDIS_URL!)
const CLICKUP_BASE = 'https://api.clickup.com/api/v2'

// ── Types ────────────────────────────────────────────────────────────────────

type StatusEvent = {
  fromStatus: string
  toStatus: string
  userId: string
  timestamp: number
}

type AssigneeInfo = {
  id: string
  name: string
  role: Role | null
}

type CampaignRow = {
  taskId: string
  taskName: string
  taskUrl: string
  client: string
  currentStatus: string
  assignees: AssigneeInfo[]
  activeOwnerId: string | null
  activeOwnerName: string | null
  dateCreatedMs: number
  dateUpdatedMs: number
  dateDoneMs: number | null
  hoursSinceUpdate: number
  overallHours: number | null
  flags: string[]
  hasAccurateHistory: boolean
}

type MemberMetric = {
  memberId: string
  name: string
  role: Role
  pod: string
  activeTasks: number
  stuckTasks: number
  frozenTasks: number
  completedTasks: number
  avgHoursSinceUpdate: number
}

export type TeamPerfResponse = {
  members: MemberMetric[]
  campaigns: CampaignRow[]
  generatedAt: string
  fromCache: boolean
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function cacheKey(dateFrom: string, dateTo: string) {
  return `team-perf:${dateFrom}:${dateTo}`
}

async function getFromCache(key: string): Promise<TeamPerfResponse | null> {
  try {
    const val = await redis.get(key)
    return val ? JSON.parse(val) : null
  } catch { return null }
}

async function setCache(key: string, data: TeamPerfResponse) {
  try {
    await redis.set(key, JSON.stringify(data), 'EX', 3600)
  } catch { /* non-fatal */ }
}

// ── ClickUp fetchers ─────────────────────────────────────────────────────────

async function fetchAllEmailStrategyListIds(
  spaceId: string,
  headers: Record<string, string>,
): Promise<Array<{ listId: string; clientName: string }>> {
  const res = await fetch(`${CLICKUP_BASE}/space/${spaceId}/folder?archived=false`, { headers })
  if (!res.ok) return []
  const json = await res.json()
  const results: Array<{ listId: string; clientName: string }> = []
  for (const folder of json.folders || []) {
    for (const list of folder.lists || []) {
      if (list.name.toLowerCase().trim().includes('email strategy')) {
        results.push({ listId: list.id, clientName: folder.name })
      }
    }
  }
  return results
}

async function fetchTasksFromList(
  listId: string,
  headers: Record<string, string>,
  dateFromMs: number,
): Promise<any[]> {
  const tasks: any[] = []
  for (let page = 0; page <= 5; page++) {
    const url = `${CLICKUP_BASE}/list/${listId}/task?archived=false&include_closed=true&page=${page}&date_updated_gt=${dateFromMs}`
    const res = await fetch(url, { headers })
    if (!res.ok) break
    const json = await res.json()
    const batch = json.tasks || []
    tasks.push(...batch)
    if (json.last_page !== false || batch.length === 0) break
  }
  return tasks
}

// Remove "blip" events — status changes reversed within the threshold (accidental clicks)
function filterBlipEvents(events: StatusEvent[], thresholdMs = 30_000): StatusEvent[] {
  if (events.length < 2) return events
  const sorted = [...events].sort((a, b) => a.timestamp - b.timestamp)
  const keep = new Array(sorted.length).fill(true)
  for (let i = 0; i < sorted.length - 1; i++) {
    if (!keep[i]) continue
    const next = sorted[i + 1]
    if (
      next.fromStatus === sorted[i].toStatus &&
      next.timestamp - sorted[i].timestamp < thresholdMs
    ) {
      keep[i] = false
      keep[i + 1] = false
    }
  }
  return sorted.filter((_, i) => keep[i])
}

// Batch-fetch all task histories from Redis in a single pipeline round-trip
async function fetchAllHistories(taskIds: string[]): Promise<Map<string, StatusEvent[]>> {
  const pipeline = redis.pipeline()
  for (const id of taskIds) pipeline.zrange(`task-history:${id}`, 0, -1)
  const results = await pipeline.exec()
  const map = new Map<string, StatusEvent[]>()
  taskIds.forEach((id, i) => {
    const raw = (results?.[i]?.[1] as string[]) ?? []
    map.set(id, raw.map(r => JSON.parse(r) as StatusEvent))
  })
  return map
}

// ── Processing ───────────────────────────────────────────────────────────────

function computeCampaignRow(
  task: any,
  clientName: string,
  events: StatusEvent[],
): CampaignRow {
  const now = Date.now()
  const dateCreatedMs = parseInt(task.date_created ?? '0', 10)
  const dateUpdatedMs = parseInt(task.date_updated ?? '0', 10)
  const dateDoneMs = task.date_done ? parseInt(task.date_done, 10) : null
  const currentStatus = normalizeStatus(task.status?.status ?? task.status ?? '')

  const cleanEvents = filterBlipEvents(events)

  // Accurate timing: find when this task last entered its current status
  let hoursSinceUpdate: number
  let hasAccurateHistory = false
  if (cleanEvents.length > 0) {
    const lastEntry = [...cleanEvents].reverse().find(e => e.toStatus === currentStatus)
    if (lastEntry) {
      hoursSinceUpdate = (now - lastEntry.timestamp) / 3_600_000
      hasAccurateHistory = true
    } else {
      hoursSinceUpdate = dateUpdatedMs > 0 ? (now - dateUpdatedMs) / 3_600_000 : 0
    }
  } else {
    hoursSinceUpdate = dateUpdatedMs > 0 ? (now - dateUpdatedMs) / 3_600_000 : 0
  }

  const overallHours = dateDoneMs && dateCreatedMs > 0 ? (dateDoneMs - dateCreatedMs) / 3_600_000 : null

  const assignees: AssigneeInfo[] = (task.assignees ?? []).map((a: any) => {
    const id = String(a.id)
    const member = getMemberById(id)
    return { id, name: a.username ?? a.email ?? id, role: member?.role ?? null }
  })

  const activeRole: Role | null = STATUS_CURRENT_OWNER[currentStatus] ?? null
  let activeOwnerId: string | null = null
  let activeOwnerName: string | null = null
  if (activeRole) {
    const match = assignees.find(a => a.role === activeRole)
    if (match) {
      activeOwnerId = match.id
      activeOwnerName = match.name
    } else {
      const fallback = TEAM_MEMBERS.find(m => m.role === activeRole)
      if (fallback) {
        activeOwnerId = fallback.clickupUserId
        activeOwnerName = fallback.name
      }
    }
  }

  const flags: string[] = []
  const slaCutoff = STATUS_SLA_HOURS[currentStatus]
  if (slaCutoff && hoursSinceUpdate > slaCutoff) flags.push('stuck_overdue')
  if (hoursSinceUpdate >= 31 * 24 && currentStatus !== 'complete') flags.push('frozen')
  if (overallHours !== null && overallHours > 336) flags.push('overall_overdue')

  return {
    taskId: task.id,
    taskName: task.name,
    taskUrl: task.url ?? `https://app.clickup.com/t/${task.id}`,
    client: clientName,
    currentStatus,
    assignees,
    activeOwnerId,
    activeOwnerName,
    dateCreatedMs,
    dateUpdatedMs,
    dateDoneMs,
    hoursSinceUpdate,
    overallHours,
    flags,
    hasAccurateHistory,
  }
}

function aggregateMembers(campaigns: CampaignRow[]): MemberMetric[] {
  const byMember: Record<string, {
    member: TeamMember
    activeTasks: number
    stuckTasks: number
    frozenTasks: number
    completedTasks: number
    activeHours: number[]
  }> = {}

  function ensure(member: TeamMember) {
    if (!byMember[member.clickupUserId]) {
      byMember[member.clickupUserId] = { member, activeTasks: 0, stuckTasks: 0, frozenTasks: 0, completedTasks: 0, activeHours: [] }
    }
  }

  for (const c of campaigns) {
    const isDone = c.currentStatus === 'complete'
    const isFrozen = c.flags.includes('frozen')
    if (c.activeOwnerId && !isDone) {
      const member = getMemberById(c.activeOwnerId)
      if (member) {
        ensure(member)
        if (isFrozen) {
          byMember[member.clickupUserId].frozenTasks++
        } else {
          byMember[member.clickupUserId].activeTasks++
          byMember[member.clickupUserId].activeHours.push(c.hoursSinceUpdate)
          if (c.flags.includes('stuck_overdue')) byMember[member.clickupUserId].stuckTasks++
        }
      }
    }
    if (isDone) {
      for (const a of c.assignees) {
        if (!a.role) continue
        const member = getMemberById(a.id)
        if (member) {
          ensure(member)
          byMember[member.clickupUserId].completedTasks++
        }
      }
    }
  }

  for (const member of TEAM_MEMBERS) ensure(member)

  return Object.values(byMember).map(({ member, activeTasks, stuckTasks, frozenTasks, completedTasks, activeHours }) => ({
    memberId: member.clickupUserId,
    name: member.name,
    role: member.role,
    pod: member.pod,
    activeTasks,
    stuckTasks,
    frozenTasks,
    completedTasks,
    avgHoursSinceUpdate: activeHours.length > 0 ? activeHours.reduce((a, b) => a + b, 0) / activeHours.length : 0,
  }))
}

// ── Route handler ────────────────────────────────────────────────────────────

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const dateFrom = params.get('dateFrom') || new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10)
  const dateTo = params.get('dateTo') || new Date().toISOString().slice(0, 10)
  const refresh = params.get('refresh') === '1'

  const apiKey = process.env.CLICKUP_API_KEY
  const spaceId = process.env.CLICKUP_SPACE_ID
  if (!apiKey || !spaceId) {
    return NextResponse.json({ error: 'ClickUp credentials not configured' }, { status: 500 })
  }
  const headers = { Authorization: apiKey }

  const key = cacheKey(dateFrom, dateTo)
  if (!refresh) {
    const cached = await getFromCache(key)
    if (cached) return NextResponse.json({ ...cached, fromCache: true })
  }

  const dateFromMs = new Date(dateFrom).getTime()
  const lists = await fetchAllEmailStrategyListIds(spaceId, headers)

  const tasksByClient: Array<{ task: any; clientName: string }> = []
  for (const { listId, clientName } of lists) {
    const tasks = await fetchTasksFromList(listId, headers, dateFromMs)
    for (const task of tasks) tasksByClient.push({ task, clientName })
  }

  const taskIds = tasksByClient.map(t => t.task.id)
  const histories = await fetchAllHistories(taskIds)

  const campaigns: CampaignRow[] = tasksByClient.map(({ task, clientName }) =>
    computeCampaignRow(task, clientName, histories.get(task.id) ?? []),
  )

  const members = aggregateMembers(campaigns)
  const result: TeamPerfResponse = { members, campaigns, generatedAt: new Date().toISOString(), fromCache: false }

  await setCache(key, result)
  return NextResponse.json(result)
}
