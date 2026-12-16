import type { MetaStats, PlayerProfile, RankEntry } from './types'

export interface WinRecord {
  pct: number
  games: number
}

const rate = (wins: number, games: number): WinRecord | null => (games > 0 ? { pct: Math.round((wins / games) * 100), games } : null)

/**
 * Ranked record this season. The client can report 0 losses for other players
 * because it hides them; that would read as 100%, so it counts as unknown.
 */
export function seasonRate(r: RankEntry | null | undefined): WinRecord | null {
  if (!r || (r.losses === 0 && r.wins >= 5)) return null
  return rate(r.wins, r.wins + r.losses)
}

/** Win rate over the last games in the match history (up to 20). */
export function recentRate(p: PlayerProfile | undefined): WinRecord | null {
  return p ? rate(p.recent.filter((g) => g.win).length, p.recent.length) : null
}

/** Win rate on one champion within those games. */
export function championRate(p: PlayerProfile | undefined, championId: number): WinRecord | null {
  const c = p?.champions.find((x) => x.championId === championId)
  return c ? rate(c.wins, c.games) : null
}

/** Meta win rate of a champion in a lane ("TOP", "UTILITY"…), this patch. */
export function metaRate(meta: MetaStats | null, championId: number, lane: string): number | null {
  return meta?.byLane[lane.toLowerCase()]?.find((r) => r.championId === championId)?.winRate ?? null
}

/** Average of the recent win rates we know, for a quick team comparison. */
export function teamRecent(profiles: (PlayerProfile | undefined)[]): { pct: number; known: number } | null {
  const known = profiles.map(recentRate).filter((r): r is WinRecord => !!r)
  return known.length ? { pct: Math.round(known.reduce((a, r) => a + r.pct, 0) / known.length), known: known.length } : null
}
