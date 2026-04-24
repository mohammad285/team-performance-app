import { NextRequest, NextResponse } from 'next/server'
import Redis from 'ioredis'

const redis = new Redis(process.env.REDIS_URL!)
const KEY = 'slack-user-map'

async function getMap(): Promise<Record<string, string>> {
  const val = await redis.get(KEY)
  return val ? JSON.parse(val) : {}
}

export async function GET() {
  const map = await getMap()
  return NextResponse.json(map)
}

export async function POST(request: NextRequest) {
  const { channelId, userId } = await request.json()
  if (!channelId) return NextResponse.json({ error: 'Missing channelId' }, { status: 400 })
  const map = await getMap()
  if (userId) {
    map[channelId] = userId
  } else {
    delete map[channelId]
  }
  await redis.set(KEY, JSON.stringify(map))
  return NextResponse.json({ ok: true })
}

export async function DELETE(request: NextRequest) {
  const { channelId } = await request.json()
  if (!channelId) return NextResponse.json({ error: 'Missing channelId' }, { status: 400 })
  const map = await getMap()
  delete map[channelId]
  await redis.set(KEY, JSON.stringify(map))
  return NextResponse.json({ ok: true })
}
