import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

export async function POST(request: NextRequest) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: 'ANTHROPIC_API_KEY not configured' }, { status: 500 })
  }

  let body: any
  try { body = await request.json() } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { question, members, campaigns } = body
  if (!question || !members || !campaigns) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  const membersText = members
    .map((m: any) =>
      `- ${m.name} (${m.role}, ${m.pod}): active=${m.activeTasks}, stuck=${m.stuckTasks}, frozen=${m.frozenTasks}, completed=${m.completedTasks}, avgWait=${Math.round(m.avgHoursSinceUpdate)}h`,
    )
    .join('\n')

  const campaignsText = campaigns
    .slice(0, 200)
    .map((c: any) =>
      `- "${c.taskName}" | ${c.client} | ${c.currentStatus} | owner: ${c.activeOwnerName ?? 'none'} | wait: ${Math.round(c.hoursSinceUpdate)}h | flags: ${c.flags.join(',') || 'none'}`,
    )
    .join('\n')

  const systemPrompt = `You are a team performance analyst for Fluid Creatives, an email marketing agency.

TEAM MEMBERS:
${membersText}

CAMPAIGNS (up to 200):
${campaignsText}

SLA thresholds: copywriter=48h, designer=72h, strategist=24h, implementer=48h
Frozen = untouched 31+ days.

RESPONSE RULES — follow these exactly, every time:
1. Always use **bold** for names and key numbers.
2. Always use bullet points (- ) for lists. Never write a wall of text.
3. Structure every response as a mini report:
   - A one-line summary at the top (bold the most important number)
   - Then bullet points with the details
   - End with a one-line verdict or recommendation if relevant
4. When comparing people, do one block per person, clearly separated.
5. Numbers must be exact from the data — never vague like "many" or "several".
6. Keep it short and scannable. No long paragraphs.

SLACK REMINDERS:
If the user asks to send a reminder or notification to a client, use the send_slack_reminder tool.
Match the client name to the exact folder/client name from the campaigns data above.`

  const tools: Anthropic.Tool[] = [
    {
      name: 'send_slack_reminder',
      description: 'Send a Slack approval reminder to a specific client right now. Use this when the user asks to send a reminder, notification, or message to a client.',
      input_schema: {
        type: 'object' as const,
        properties: {
          client: { type: 'string', description: 'The exact client/folder name as it appears in the campaigns data' },
        },
        required: ['client'],
      },
    },
  ]

  const message = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1024,
    system: systemPrompt,
    tools,
    messages: [{ role: 'user', content: question }],
  })

  // Handle tool use
  const toolUse = message.content.find(b => b.type === 'tool_use')
  if (toolUse && toolUse.type === 'tool_use' && toolUse.name === 'send_slack_reminder') {
    const input = toolUse.input as { client: string }
    const baseUrl = process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : 'http://localhost:3000'

    let toolResult: string
    try {
      const res = await fetch(`${baseUrl}/api/slack/remind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client: input.client }),
      })
      const json = await res.json()
      toolResult = json.ok
        ? `Reminder sent to ${input.client} — ${json.taskCount} task${json.taskCount !== 1 ? 's' : ''} notified.`
        : `Could not send reminder: ${json.error ?? 'Unknown error'}`
    } catch (e: any) {
      toolResult = `Failed to send reminder: ${e.message}`
    }

    // Send tool result back to Claude for final response
    const followUp = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 256,
      system: systemPrompt,
      tools,
      messages: [
        { role: 'user', content: question },
        { role: 'assistant', content: message.content },
        {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: toolUse.id, content: toolResult }],
        },
      ],
    })

    const finalText = followUp.content.find(b => b.type === 'text')
    return NextResponse.json({ answer: finalText?.type === 'text' ? finalText.text : toolResult })
  }

  const textBlock = message.content.find(b => b.type === 'text')
  const answer = textBlock?.type === 'text' ? textBlock.text : ''
  return NextResponse.json({ answer })
}
