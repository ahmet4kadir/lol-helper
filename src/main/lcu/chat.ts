import type { LcuConnector } from './connector'

interface Conversation {
  id: string
  type: string // "championSelect" | "club" | "chat" ...
}

export interface ChatMessage {
  id: string
  type: string
  body: string
  fromSummonerId?: number
  fromPuuid?: string
  fromObfuscatedSummonerId?: number
  fromObfuscatedPuuid?: string
}

type Lcu = Pick<LcuConnector, 'request'>

async function champSelectChat(lcu: Lcu): Promise<string> {
  const convs = await lcu.request<Conversation[]>('GET', '/lol-chat/v1/conversations')
  const cs = convs.find((c) => c.type === 'championSelect')
  if (!cs) throw new Error('No champ select conversation')
  return `/lol-chat/v1/conversations/${encodeURIComponent(cs.id)}/messages`
}

/** Posts a message into the current champ select lobby chat. */
export async function sendChampSelectMessage(lcu: Lcu, body: string): Promise<void> {
  await lcu.request('POST', await champSelectChat(lcu), { body, type: 'chat' })
}

/** What players wrote in champ select, without "joined the room" lines. */
export async function readChampSelectChat(lcu: Lcu): Promise<ChatMessage[]> {
  const all = await lcu.request<ChatMessage[]>('GET', await champSelectChat(lcu))
  return (all ?? []).filter((m) => m.type !== 'system' && !!m.body).slice(-100)
}
