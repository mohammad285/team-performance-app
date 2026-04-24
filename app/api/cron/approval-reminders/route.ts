import { NextResponse } from 'next/server'
import Redis from 'ioredis'
import { fetchTaskDetails, buildSlackMessage, type PendingTask } from '@/lib/approval-message'
import { getClientChannelMap } from '@/lib/sheets'
import { sendSlackMessage } from '@/lib/slack'

const redis = new Redis(process.env.REDIS_URL!)
const FIFTEEN_MINUTES = 15 * 60 * 1000

export async function GET() {
  const enabled = await redis.get('slack-automation-enabled')
  if (enabled === 'false') return NextResponse.json({ ok: true, skipped: true, reason: 'automation disabled' })

  const apiKey = process.env.CLICKUP_API_KEY
  if (!apiKey) return NextResponse.json({ error: 'Missing CLICKUP_API_KEY' }, { status: 500 })
  const headers = { Authorization: apiKey }

  // Scan all pending-notify keys
  const keys: string[] = []
  let cursor = '0'
  do {
    const [next, batch] = await redis.scan(cursor, 'MATCH', 'pending-notify:*', 'COUNT', 100)
    cursor = next
    keys.push(...batch)
  } while (cursor !== '0')

  if (keys.length === 0) return NextResponse.json({ ok: true, sent: 0 })

  const now = Date.now()
  const ready: string[] = []

  // Filter to keys older than 15 min
  const values = await Promise.all(keys.map(k => redis.get(k)))
  for (let i = 0; i < keys.length; i++) {
    const val = values[i]
    if (!val) continue
    const { enteredAt } = JSON.parse(val)
    if (now - enteredAt >= FIFTEEN_MINUTES) ready.push(keys[i])
  }

  if (ready.length === 0) return NextResponse.json({ ok: true, sent: 0 })

  // Fetch task details for ready tasks (include fromStatus stored in Redis)
  const taskIds = ready.map(k => k.replace('pending-notify:', ''))
  const pendingValues = await Promise.all(ready.map(k => redis.get(k)))
  const fromStatusMap: Record<string, string | undefined> = {}
  pendingValues.forEach((val, i) => {
    if (val) fromStatusMap[taskIds[i]] = JSON.parse(val).fromStatus
  })
  const taskDetails = await Promise.all(taskIds.map(id => fetchTaskDetails(id, fromStatusMap[id], headers)))

  // Group by client
  const byClient: Record<string, PendingTask[]> = {}
  for (const task of taskDetails) {
    if (!task) continue
    if (!byClient[task.client]) byClient[task.client] = []
    byClient[task.client].push(task)
  }

  const channelMap = await getClientChannelMap()
  const userMapRaw = await redis.get('slack-user-map')
  const userMap: Record<string, string> = userMapRaw ? JSON.parse(userMapRaw) : {}
  let sent = 0

  for (const [client, tasks] of Object.entries(byClient)) {
    const channelId = channelMap[client]
    if (!channelId) continue
    const userIdToTag = userMap[channelId]
    const message = buildSlackMessage(client, tasks, userIdToTag)
    try {
      await sendSlackMessage(channelId, message)
      sent++
    } catch (e) {
      console.error(`Failed to send Slack message for ${client}:`, e)
    }
  }

  // Delete sent keys
  if (ready.length > 0) await redis.del(...ready)

  return NextResponse.json({ ok: true, sent, processed: ready.length })
}
