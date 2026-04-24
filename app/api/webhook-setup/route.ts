import { NextResponse } from 'next/server'
import Redis from 'ioredis'

const redis = new Redis(process.env.REDIS_URL!)
const CLICKUP_TEAM_ID = '9017094689'
const WEBHOOK_ENDPOINT = 'https://team-performance-app-sage.vercel.app/api/webhooks/clickup'

export async function GET() {
  const apiKey = process.env.CLICKUP_API_KEY
  if (!apiKey) return NextResponse.json({ error: 'Missing CLICKUP_API_KEY' }, { status: 500 })

  const res = await fetch(`https://api.clickup.com/api/v2/team/${CLICKUP_TEAM_ID}/webhook`, {
    method: 'POST',
    headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: WEBHOOK_ENDPOINT,
      events: ['taskStatusUpdated'],
    }),
  })

  const json = await res.json()
  if (!res.ok) return NextResponse.json({ error: json }, { status: 500 })

  const secret: string = json.webhook?.secret ?? ''
  if (secret) await redis.set('webhook:secret', secret)

  return NextResponse.json({
    ok: true,
    webhookId: json.webhook?.id,
    endpoint: WEBHOOK_ENDPOINT,
    secretStored: !!secret,
  })
}
