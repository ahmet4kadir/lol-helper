import type { AppState, SwapKind } from '@shared/types'
import type { LcuConnector } from '../lcu/connector'
import { champSelectAction } from '../lcu/champSelectActions'
import { readChampSelectChat, sendChampSelectMessage } from '../lcu/chat'
import { buildRemoteView, type RemoteView } from './view'

export interface RemoteDeps {
  lcu: Pick<LcuConnector, 'request'>
  getState: () => AppState
  /** Sets the recommended spells and runes; resolves to what happened. */
  applyLoadout: (championId: number) => Promise<string[]>
  /** The player is choosing from the phone, so AFK mode has to stop. */
  onManualAction: () => void
}

/** Which answer fits which swap state. */
const SWAP_OPS: Record<string, string[]> = { RECEIVED: ['accept', 'decline'], AVAILABLE: ['request'], SENT: ['cancel'] }
const SWAP_PATH: Record<SwapKind, string> = { champion: 'champion-swaps', 'pick-order': 'pick-order-swaps', position: 'position-swaps' }
const MAX_CHAT = 300

/** Reads state for the phone page and carries out what is tapped there. One tap, one request. */
export class RemoteCommands {
  private seen: { cs: AppState['champSelect']; at: number } = { cs: null, at: 0 }

  constructor(private readonly d: RemoteDeps) {}

  async view(): Promise<RemoteView> {
    const { lcu, getState } = this.d
    const cs = getState().champSelect
    if (cs !== this.seen.cs) this.seen = { cs, at: Date.now() }
    const type = cs?.myAction?.type
    const idsPath = type === 'ban' ? 'bannable' : type === 'pick' ? 'pickable' : null
    const [readyCheck, allowed, chat] = await Promise.all([
      getState().phase === 'ReadyCheck'
        ? lcu.request<{ state?: string; playerResponse?: string }>('GET', '/lol-matchmaking/v1/ready-check').catch(() => null)
        : null,
      idsPath ? lcu.request<number[]>('GET', `/lol-champ-select/v1/${idsPath}-champion-ids`).catch(() => null) : null,
      cs ? readChampSelectChat(lcu).catch(() => []) : []
    ])
    return buildRemoteView(getState(), {
      readyCheck,
      allowed: Array.isArray(allowed) && allowed.length ? allowed : null,
      chat,
      ageMs: Date.now() - this.seen.at
    })
  }

  /** `raw` comes from the network: everything in it is checked before it reaches the client. */
  async run(raw: unknown): Promise<string> {
    const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const { lcu, getState } = this.d
    const s = getState()
    switch (c.type) {
      case 'ready': {
        if (s.phase !== 'ReadyCheck') throw new Error('No match to accept')
        await lcu.request('POST', `/lol-matchmaking/v1/ready-check/${c.accept === true ? 'accept' : 'decline'}`)
        return c.accept === true ? 'Accepted' : 'Declined'
      }
      case 'champion': {
        const champ = s.champions[Number(c.championId)]
        // The page names the turn it was showing, so a late tap cannot land on the next one.
        if (!champ || typeof c.actionId !== 'number') throw new Error('Unknown champion')
        this.d.onManualAction()
        const lock = c.lock === true
        const { type } = await champSelectAction(lcu, champ.id, lock, c.actionId)
        return `${lock ? (type === 'ban' ? 'Banned' : 'Picked') : 'Showing'} ${champ.name}`
      }
      case 'swap': {
        const swap = s.champSelect?.swaps?.find((w) => w.kind === c.kind && w.id === c.id)
        const op = String(c.op)
        if (!swap || !SWAP_OPS[swap.state]?.includes(op)) throw new Error('This swap is no longer open')
        await lcu.request('POST', `/lol-champ-select/v1/session/${SWAP_PATH[swap.kind]}/${swap.id}/${op}`)
        return 'Done'
      }
      case 'chat': {
        const text = typeof c.text === 'string' ? c.text.trim().slice(0, MAX_CHAT) : ''
        if (!text) throw new Error('Empty message')
        await sendChampSelectMessage(lcu, text)
        return 'Sent'
      }
      case 'loadout': {
        const id = s.champSelect?.myTeam.find((p) => p.isSelf)?.championId
        if (!id || s.champSelect?.myAction) throw new Error('Lock in a champion first')
        return (await this.d.applyLoadout(id)).join('. ')
      }
      default:
        throw new Error('Unknown command')
    }
  }
}
