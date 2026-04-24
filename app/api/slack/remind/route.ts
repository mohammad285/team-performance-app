import { NextRequest, NextResponse } from 'next/server'
import Redis from 'ioredis'
import { fetchClientApprovalTasks, buildSlackMessage } from '@/lib/approval-message'
import { getClientChannelMap } from '@/lib/sheets'
import { sendSlackMessage } from '@/lib/slack'

const redis = new Redis(process.env.REDIS_URL!)

export async function POST(request: NextRequest) {
  const apiKey = process.env.CLICKUP_API_KEY
  const spaceId = process.env.CLICKUP_SPACE_ID
  if (!apiKey || !spaceId) {
    return NextResponse.json({ error: 'Missing ClickUp credentials' }, { status: 500 })
  }

  let body: any
  try { body = await request.json() } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { client } = body
  if (!client) return NextResponse.json({ error: 'Missing client' }, { status: 400 })

  const headers = { Authorization: apiKey }
  const tasks = await fetchClientApprovalTasks(client, spaceId, headers)

  if (tasks.length === 0) {
    return NextResponse.json({ ok: true, message: `No tasks in "wait for client approval" for ${client}` })
  }

  const channelMap = await getClientChannelMap()
  const channelId = channelMap[client]
  if (!channelId) {
    return NextResponse.json({ error: `No Slack channel found for client: ${client}` }, { status: 404 })
  }

  const userMapRaw = await redis.get('slack-user-map')
  const userMap: Record<string, string> = userMapRaw ? JSON.parse(userMapRaw) : {}
  const userIdToTag = userMap[channelId]
  const message = buildSlackMessage(client, tasks, userIdToTag)
  await sendSlackMessage(channelId, message)

  return NextResponse.json({ ok: true, taskCount: tasks.length, client })
}
