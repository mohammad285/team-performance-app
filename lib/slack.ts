import { WebClient } from '@slack/web-api'

const slack = new WebClient(process.env.SLACK_BOT_TOKEN)

export async function sendSlackMessage(channelId: string, text: string): Promise<void> {
  await slack.chat.postMessage({ channel: channelId, text, mrkdwn: true })
}
