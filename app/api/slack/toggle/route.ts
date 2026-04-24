import { NextRequest, NextResponse } from 'next/server'
import Redis from 'ioredis'

const redis = new Redis(process.env.REDIS_URL!)
const KEY = 'slack-automation-enabled'

export async function GET() {
  const val = await redis.get(KEY)
  const enabled = val !== 'false'
  return NextResponse.json({ enabled })
}

export async function POST(request: NextRequest) {
  const { enabled } = await request.json()
  await redis.set(KEY, enabled ? 'true' : 'false')
  return NextResponse.json({ enabled })
}
