import { NextRequest, NextResponse } from 'next/server'
import { createHmac } from 'crypto'
import Redis from 'ioredis'
import { normalizeStatus } from '@/lib/team-config'

const redis = new Redis(process.env.REDIS_URL!)

export async function POST(request: NextRequest) {
  const body = await request.text()

  // Verify ClickUp signature
  const secret = await redis.get('webhook:secret')
  if (secret) {
    const sig = request.headers.get('x-signature') ?? ''
    const expected = createHmac('sha256', secret).update(body).digest('hex')
    if (sig !== expected) {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
    }
  }

  let payload: any
  try {
    payload = JSON.parse(body)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const taskId: string = payload.task_id
  const items: any[] = payload.history_items ?? []

  const pipeline = redis.pipeline()
  let enteredApproval = false
  let approvalTimestamp = 0
  let approvalFromStatus = ''

  for (const item of items) {
    if (item.field !== 'status') continue
    const timestamp = parseInt(item.date ?? '0', 10)
    if (!timestamp) continue
    const fromStatus = normalizeStatus(item.before?.status ?? '')
    const toStatus = normalizeStatus(item.after?.status ?? '')
    const event = { fromStatus, toStatus, userId: String(item.user?.id ?? ''), timestamp }
    pipeline.zadd(`task-history:${taskId}`, timestamp, JSON.stringify(event))
    if (toStatus === 'wait for client approval') {
      enteredApproval = true
      approvalTimestamp = timestamp
      approvalFromStatus = fromStatus
    }
  }
  await pipeline.exec()

  if (enteredApproval) {
    await redis.set(
      `pending-notify:${taskId}`,
      JSON.stringify({ taskId, enteredAt: approvalTimestamp, fromStatus: approvalFromStatus }),
      'EX', 86400,
    )
  }

  return NextResponse.json({ ok: true })
}
