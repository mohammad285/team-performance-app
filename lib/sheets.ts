import Redis from 'ioredis'

const redis = new Redis(process.env.REDIS_URL!)
const CACHE_KEY = 'sheets-cache'
const CACHE_TTL = 3600

export async function getClientChannelMap(): Promise<Record<string, string>> {
  const cached = await redis.get(CACHE_KEY)
  if (cached) return JSON.parse(cached)

  const apiKey = process.env.GOOGLE_API_KEY
  const sheetId = process.env.GOOGLE_SHEETS_ID
  if (!apiKey || !sheetId) return {}

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/A:C?key=${apiKey}`
  const res = await fetch(url)
  if (!res.ok) return {}

  const json = await res.json()
  const rows: string[][] = json.values ?? []
  const map: Record<string, string> = {}
  for (const row of rows.slice(1)) { // skip header row
    const channelId = row[1]  // column B: Slack ID
    const clickupFolder = row[2]  // column C: ClickUp folder name
    if (clickupFolder && channelId) map[String(clickupFolder).trim()] = String(channelId).trim()
  }

  await redis.set(CACHE_KEY, JSON.stringify(map), 'EX', CACHE_TTL)
  return map
}
