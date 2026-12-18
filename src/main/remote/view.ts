import type { AppState, SwapKind } from '@shared/types'
import { LANE_LABEL } from '@shared/analysis'
import { takenChampions } from '@shared/afk'
import type { ChatMessage } from '../lcu/chat'

/** What the phone page shows. Teammates are lanes, never names: the client may be hiding those. */
export interface RemoteView {
  connected: boolean
  phase: string
  readyCheck: { response: string } | null
  champSelect: {
    phase: string
    secondsLeft: number
    lane: string
    action: { id: number; type: string; championId: number } | null
    /** Champions the current ban or pick can use. */
    available: number[]
    /** Locked in and nothing left to choose, so spells and runes can be set. */
    canSetLoadout: boolean
    allies: { label: string; self: boolean; championId: number; intentId: number; swaps: { kind: SwapKind; id: number; state: string }[] }[]
    enemies: number[]
    bans: number[]
    chat: { id: string; from: string; self: boolean; body: string }[]
  } | null
}

export interface RemoteExtras {
  readyCheck: { state?: string; playerResponse?: string } | null
  /** From the client; null when it does not say. */
  allowed: number[] | null
  chat: ChatMessage[]
  /** How long ago the champ select state (and its timer) arrived. */
  ageMs: number
}

const SHOWN_SWAPS = new Set(['RECEIVED', 'SENT', 'AVAILABLE'])

export function buildRemoteView(s: AppState, x: RemoteExtras): RemoteView {
  const cs = s.champSelect
  const view: RemoteView = {
    connected: s.lcuConnected,
    phase: s.phase,
    readyCheck: x.readyCheck?.state === 'InProgress' ? { response: x.readyCheck.playerResponse ?? 'None' } : null,
    champSelect: null
  }
  if (!cs) return view
  const label = (i: number): string => LANE_LABEL[cs.myTeam[i]?.assignedPosition || 'none'] ?? `Player ${i + 1}`
  const taken = takenChampions(cs)
  const me = cs.myTeam.find((p) => p.isSelf)
  const sender = (m: ChatMessage): number =>
    cs.myTeam.findIndex(
      (p) =>
        (!!p.puuid && (p.puuid === m.fromPuuid || p.puuid === m.fromObfuscatedPuuid)) ||
        (!!p.summonerId && p.summonerId === m.fromSummonerId) ||
        (!!p.obfuscatedSummonerId && p.obfuscatedSummonerId === m.fromObfuscatedSummonerId)
    )
  view.champSelect = {
    phase: cs.timerPhase,
    secondsLeft: Math.max(0, Math.round((cs.timeLeftMs - x.ageMs) / 1000)),
    lane: me?.assignedPosition ? (LANE_LABEL[me.assignedPosition] ?? '') : '',
    action: cs.myAction && { id: cs.myAction.id, type: cs.myAction.type, championId: cs.myAction.championId },
    available: cs.myAction ? (x.allowed ?? Object.keys(s.champions).map(Number)).filter((id) => s.champions[id] && !taken.has(id)) : [],
    canSetLoadout: !!me?.championId && !cs.myAction && cs.timerPhase !== 'PLANNING',
    allies: cs.myTeam.map((p, i) => ({
      label: label(i),
      self: p.isSelf,
      championId: p.championId,
      intentId: p.pickIntentId,
      swaps: (cs.swaps ?? []).filter((w) => w.cellId === p.cellId && SHOWN_SWAPS.has(w.state)).map(({ kind, id, state }) => ({ kind, id, state }))
    })),
    enemies: cs.theirTeam.map((p) => p.championId),
    bans: [...cs.myBans, ...cs.theirBans],
    chat: x.chat.map((m) => {
      const i = sender(m)
      const self = !!cs.myTeam[i]?.isSelf
      return { id: m.id, from: self ? 'You' : i >= 0 ? label(i) : 'Teammate', self, body: m.body }
    })
  }
  return view
}
