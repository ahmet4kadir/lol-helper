import type { LcuConnector } from './connector'

export interface AutoAcceptDeps {
  lcu: Pick<LcuConnector, 'request'>
  /** On, and the client is still asking. */
  wanted: () => boolean
  /** Time left for somebody at the desk to decline first. */
  delayMs?: number
}

const PATH = '/lol-matchmaking/v1/ready-check'
const TRIES = 3
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Accepts the current ready check unless the player answered it. Returns whether it accepted. */
export async function autoAccept({ lcu, wanted, delayMs = 2000 }: AutoAcceptDeps): Promise<boolean> {
  let error: unknown
  for (let i = 0; i < TRIES; i++) {
    await sleep(i ? delayMs / 2 : delayMs)
    if (!wanted()) return false
    try {
      const check = await lcu.request<{ state?: string; playerResponse?: string }>('GET', PATH)
      if (check?.state !== 'InProgress' || (check.playerResponse ?? 'None') !== 'None' || !wanted()) return false
      await lcu.request('POST', `${PATH}/accept`)
      return true
    } catch (e) {
      error = e
    }
  }
  throw error
}
