import Redis from 'ioredis'

const redis = new Redis(process.env.REDIS_URL!)
const CLICKUP_BASE = 'https://api.clickup.com/api/v2'

export type PendingTask = {
  taskId: string
  taskName: string
  client: string
  tags: string[]
  fromStatus?: string
}

const REVISION_STATUSES = ['design revision', 'copy revision']

function isAfterRevision(fromStatus?: string): boolean {
  return !!fromStatus && REVISION_STATUSES.includes(fromStatus)
}

function detectType(tags: string[]): string {
  const t = tags.map(s => s.toLowerCase()).join(' ')
  if (t.includes('flow')) return 'flow'
  if (t.includes('pop')) return 'pop-up'
  if (t.includes('sms')) return 'SMS'
  return 'campaign'
}

export function buildSlackMessage(clientName: string, tasks: PendingTask[], userIdToTag?: string): string {
  const lines = tasks.map(task => {
    const type = detectType(task.tags).toUpperCase().replace('-UP', '-UP')
    return `• ${type}: ${task.taskName}`
  })
  const itemsList = lines.join('\n')
  const tag = userIdToTag ? `<@${userIdToTag}>` : `<!channel>`
  const afterRevision = tasks.some(t => isAfterRevision(t.fromStatus))

  if (afterRevision) {
    return `Hi! 👋 The team has worked on your comments:\n\n${itemsList}\n\nPlease check and approve when you have a moment.\n\n${tag}`
  }

  return `Hi! 👋 You have items ready for your approval:\n\n${itemsList}\n\nPlease review and approve at your earliest convenience.\n\n${tag}`
}

export async function fetchTaskDetails(
  taskId: string,
  fromStatus: string | undefined,
  headers: Record<string, string>,
): Promise<PendingTask | null> {
  try {
    const res = await fetch(`${CLICKUP_BASE}/task/${taskId}`, { headers })
    if (!res.ok) return null
    const task = await res.json()
    const client = task.folder?.name ?? task.list?.name ?? 'Unknown'
    const tags: string[] = (task.tags ?? []).map((t: any) => String(t.name ?? ''))
    return { taskId, taskName: task.name ?? '', client, tags, fromStatus }
  } catch {
    return null
  }
}

async function getTaskPreviousStatus(taskId: string): Promise<string | undefined> {
  // Look up the last status transition in Redis history
  const events = await redis.zrange(`task-history:${taskId}`, 0, -1)
  const parsed = events.map(e => JSON.parse(e) as { fromStatus: string; toStatus: string; timestamp: number })
  const approvalEntry = [...parsed].reverse().find(e => e.toStatus === 'wait for client approval')
  return approvalEntry?.fromStatus
}

export async function fetchClientApprovalTasks(
  clientName: string,
  spaceId: string,
  headers: Record<string, string>,
): Promise<PendingTask[]> {
  const foldersRes = await fetch(`${CLICKUP_BASE}/space/${spaceId}/folder?archived=false`, { headers })
  if (!foldersRes.ok) return []
  const foldersJson = await foldersRes.json()
  const folder = (foldersJson.folders ?? []).find((f: any) =>
    f.name.trim().toLowerCase() === clientName.trim().toLowerCase(),
  )
  if (!folder) return []

  const tasks: PendingTask[] = []
  for (const list of folder.lists ?? []) {
    if (!list.name.toLowerCase().includes('email strategy')) continue
    const tasksRes = await fetch(
      `${CLICKUP_BASE}/list/${list.id}/task?archived=false&include_closed=false&statuses[]=wait%20for%20client%20approval`,
      { headers },
    )
    if (!tasksRes.ok) continue
    const json = await tasksRes.json()
    for (const task of json.tasks ?? []) {
      const tags: string[] = (task.tags ?? []).map((t: any) => String(t.name ?? ''))
      const fromStatus = await getTaskPreviousStatus(task.id)
      tasks.push({ taskId: task.id, taskName: task.name, client: clientName, tags, fromStatus })
    }
  }
  return tasks
}
