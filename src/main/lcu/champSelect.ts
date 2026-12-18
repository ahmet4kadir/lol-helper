import type { ChampSelectPlayer, ChampSelectState, ChampSelectSwap, SwapKind } from '@shared/types'

/** Raw shape of /lol-champ-select/v1/session (only the fields we use). */
export interface RawChampSelectSession {
  localPlayerCellId: number
  timer?: { phase?: string; adjustedTimeLeftInPhase?: number }
  myTeam?: RawCell[]
  theirTeam?: RawCell[]
  bans?: { myTeamBans?: number[]; theirTeamBans?: number[] }
  actions?: RawAction[][]
  trades?: RawSwap[]
  pickOrderSwaps?: RawSwap[]
  positionSwaps?: RawSwap[]
}

interface RawSwap {
  id: number
  cellId: number
  state: string
}

export interface RawAction {
  id: number
  actorCellId: number
  championId: number
  completed: boolean
  isInProgress: boolean
  type: string
}

interface RawCell {
  cellId: number
  championId: number
  championPickIntent?: number
  assignedPosition?: string
  summonerId?: number
  puuid?: string
  spell1Id?: number
  spell2Id?: number
  nameVisibilityType?: string
  obfuscatedSummonerId?: number
}

/**
 * Every champion banned so far, per side. `bans` can lag behind the ban
 * actions, so completed actions count too. Skipped bans come as 0 or -1.
 */
function collectBans(raw: RawChampSelectSession): { mine: number[]; theirs: number[] } {
  const mine = new Set(raw.bans?.myTeamBans ?? [])
  const theirs = new Set(raw.bans?.theirTeamBans ?? [])
  const myCells = new Set((raw.myTeam ?? []).map((c) => c.cellId))
  for (const a of (raw.actions ?? []).flat()) {
    if (a.type !== 'ban' || !a.completed || mine.has(a.championId) || theirs.has(a.championId)) continue
    ;(myCells.has(a.actorCellId) ? mine : theirs).add(a.championId)
  }
  const real = (s: Set<number>): number[] => [...s].filter((id) => id > 0)
  return { mine: real(mine), theirs: real(theirs) }
}

/** A banned champion can no longer be played, so hovers and intents on it are dropped. */
function cell(c: RawCell, localCellId: number, banned: Set<number>): ChampSelectPlayer {
  const unlessBanned = (id = 0): number => (banned.has(id) ? 0 : id)
  return {
    cellId: c.cellId,
    championId: unlessBanned(c.championId),
    pickIntentId: unlessBanned(c.championPickIntent),
    assignedPosition: c.assignedPosition ?? '',
    summonerId: c.summonerId ?? 0,
    puuid: c.puuid ?? '',
    spell1Id: c.spell1Id ?? 0,
    spell2Id: c.spell2Id ?? 0,
    isSelf: c.cellId === localCellId,
    nameVisible: c.nameVisibilityType !== 'HIDDEN',
    obfuscatedSummonerId: c.obfuscatedSummonerId ?? 0
  }
}

export function parseChampSelect(raw: RawChampSelectSession): ChampSelectState {
  const local = raw.localPlayerCellId
  const bans = collectBans(raw)
  const banned = new Set([...bans.mine, ...bans.theirs])
  return {
    localCellId: local,
    timerPhase: raw.timer?.phase ?? '',
    timeLeftMs: raw.timer?.adjustedTimeLeftInPhase ?? 0,
    myTeam: (raw.myTeam ?? []).map((c) => cell(c, local, banned)),
    theirTeam: (raw.theirTeam ?? []).map((c) => cell(c, local, banned)),
    myBans: bans.mine,
    theirBans: bans.theirs,
    myAction: myAction(raw),
    swaps: [...swaps('champion', raw.trades), ...swaps('pick-order', raw.pickOrderSwaps), ...swaps('position', raw.positionSwaps)]
  }
}

const swaps = (kind: SwapKind, raw: RawSwap[] = []): ChampSelectSwap[] => raw.map(({ id, cellId, state }) => ({ kind, id, cellId, state }))

function myAction(raw: RawChampSelectSession): ChampSelectState['myAction'] {
  const a = (raw.actions ?? []).flat().find((x) => x.actorCellId === raw.localPlayerCellId && x.isInProgress && !x.completed)
  if (!a) return null
  return { id: a.id, type: a.type, championId: a.championId, completed: a.completed, isInProgress: a.isInProgress }
}
