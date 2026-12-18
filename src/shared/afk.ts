import type { ChampLaneStats, ChampSelectState, ChampionInfo, MetaStats } from './types'
import { inferLanes, metaStrength, withMetaRoles } from './analysis'

/** Decisions of AFK mode: what to ban and pick. No I/O, so every rule is testable. */

export const MAX_AFK_CHAMPIONS = 3

export interface AfkConfig {
  /** list: the first available of `picks`. counter: best matchup into the enemy laner, `picks` as fallback. */
  mode: 'list' | 'counter'
  picks: number[]
  /** Bans in priority order; empty = strongest champion in your lane this patch. */
  bans: number[]
  /** Counter mode only considers champions with at least this many mastery points. */
  minMastery: number
}

export interface AfkLogEntry {
  at: number
  text: string
}

export interface AfkState {
  enabled: boolean
  config: AfkConfig
  log: AfkLogEntry[]
}

export const DEFAULT_AFK_CONFIG: AfkConfig = { mode: 'list', picks: [], bans: [], minMastery: 10000 }

/** Anything from disk or the UI, made safe to use. */
export function sanitizeAfkConfig(raw: unknown): AfkConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<AfkConfig>
  const ids = (v: unknown): number[] =>
    [...new Set(Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x) && x > 0) : [])].slice(0, MAX_AFK_CHAMPIONS)
  return {
    mode: r.mode === 'counter' ? 'counter' : 'list',
    picks: ids(r.picks),
    bans: ids(r.bans),
    minMastery: typeof r.minMastery === 'number' && r.minMastery >= 0 ? Math.floor(r.minMastery) : DEFAULT_AFK_CONFIG.minMastery
  }
}

export interface Choice {
  championId: number
  reason: string
}

type Champs = Record<number, ChampionInfo>

export const myLaneOf = (cs: ChampSelectState): string => cs.myTeam.find((p) => p.isSelf)?.assignedPosition ?? ''

/** Banned, or picked by either team. My own hover does not count. */
export function takenChampions(cs: ChampSelectState): Set<number> {
  const others = [...cs.myTeam.filter((p) => !p.isSelf), ...cs.theirTeam].map((p) => p.championId)
  return new Set([...cs.myBans, ...cs.theirBans, ...others].filter((id) => id > 0))
}

/** The enemy's champion in `lane`, or null while nobody there has picked. */
export function laneOpponent(cs: ChampSelectState, champions: Champs, meta: MetaStats | null, lane: string): ChampionInfo | null {
  if (!lane) return null
  const known = cs.theirTeam.find((p) => p.assignedPosition === lane)
  if (known) return champions[known.championId] ?? null
  const champs = cs.theirTeam.map((p) => withMetaRoles(champions[p.championId], meta))
  const c = champs[inferLanes(champs).findIndex((l) => l === lane)]
  // With odd picks somebody is always pushed into a lane they do not play; that is no opponent.
  return c?.roles.includes(lane) ? c : null
}

export interface Matchup {
  championId: number
  /** Win rate of `championId` against the opponent, 0..100. */
  winRate: number
  games: number
}

/** A small sample is pulled towards 50%, so 100 lucky games do not beat 5000 solid ones. */
const PRIOR_GAMES = 300
const matchupScore = (m: Matchup): number => (m.winRate * m.games + 50 * PRIOR_GAMES) / (m.games + PRIOR_GAMES)

/** Available champions I have mastery on, best matchup first. */
export function rankCounters(matchups: Matchup[], mastery: Map<number, number>, minMastery: number, free: (id: number) => boolean): Matchup[] {
  const points = (m: Matchup): number => mastery.get(m.championId) ?? 0
  return matchups
    .filter((m) => points(m) > 0 && points(m) >= minMastery && free(m.championId))
    .sort((a, b) => matchupScore(b) - matchupScore(a) || points(b) - points(a))
}

/** Most mastered available champion, among those played in `lane` when it is known. */
function comfortPick(mastery: Map<number, number>, meta: MetaStats | null, lane: string, free: (id: number) => boolean): number {
  const inLane = new Set((meta?.byLane[lane] ?? []).map((r) => r.championId))
  const ids = [...mastery]
    .filter(([id, points]) => points > 0 && free(id))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id)
  return (inLane.size ? ids.find((id) => inLane.has(id)) : ids[0]) ?? 0
}

export interface PickInput {
  config: AfkConfig
  meta: MetaStats | null
  lane: string
  opponent: ChampionInfo | null
  matchups: Matchup[]
  mastery: Map<number, number>
  free: (id: number) => boolean
}

export function choosePick(x: PickInput): Choice | null {
  const listed = x.config.picks.find(x.free)
  let why = ''
  if (x.config.mode === 'counter') {
    const best = rankCounters(x.matchups, x.mastery, x.config.minMastery, x.free)[0]
    const describe = (m: Matchup): string =>
      `${m.winRate.toFixed(1)}% into ${x.opponent?.name} over ${m.games} games, ${(x.mastery.get(m.championId) ?? 0).toLocaleString('en-US')} mastery`
    if (best && matchupScore(best) > 50) return { championId: best.championId, reason: `counter: ${describe(best)}` }
    if (!x.opponent) why = 'enemy laner not known yet, '
    else if (best) why = `no winning matchup into ${x.opponent.name}, `
    else why = `no counter with enough mastery into ${x.opponent.name}, `
    if (!listed && best) return { championId: best.championId, reason: `${why}least bad: ${describe(best)}` }
  }
  if (listed) return { championId: listed, reason: `${why}first available of your list` }
  const comfort = comfortPick(x.mastery, x.meta, x.lane, x.free)
  return comfort ? { championId: comfort, reason: `${why}nothing available on your list, your most mastered champion` } : null
}

export function chooseBan(
  config: AfkConfig,
  cs: ChampSelectState,
  meta: MetaStats | null,
  lane: string,
  free: (id: number) => boolean
): Choice | null {
  // Never ban what a teammate is showing or what I want to play.
  const wanted = new Set([...cs.myTeam.filter((p) => !p.isSelf).flatMap((p) => [p.championId, p.pickIntentId]), ...config.picks])
  const ok = (id: number): boolean => free(id) && !wanted.has(id)
  const listed = config.bans.find(ok)
  if (listed) return { championId: listed, reason: 'first available of your bans' }
  const rows: ChampLaneStats[] = lane ? (meta?.byLane[lane] ?? []) : Object.values(meta?.byLane ?? {}).flat()
  const best = rows.filter((r) => r.pickRate >= 1 && ok(r.championId)).sort((a, b) => metaStrength(b) - metaStrength(a))[0]
  return best ? { championId: best.championId, reason: `strongest ${lane || 'overall'} this patch, ${best.winRate.toFixed(1)}%` } : null
}
