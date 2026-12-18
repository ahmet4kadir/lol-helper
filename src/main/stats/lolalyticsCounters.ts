import type { ChampionInfo } from '@shared/types'
import type { Matchup } from '@shared/afk'
import { BROWSER_HEADERS, extractQwikState, findObjects, makeResolver, num } from './qwik'
import { LANE_PARAM } from './lolalytics'
import { champSlug } from './lolalyticsBuild'

/**
 * Lane matchups from a Lolalytics counters page. Each row is
 * `{ cid, vsWr, n, ... }` where `vsWr` is the win rate of the page's champion
 * against `cid`, so the challenger's own win rate is the complement.
 */
export function parseCountersHtml(html: string): Matchup[] {
  const { objs } = extractQwikState(html)
  const resolve = makeResolver(objs)
  const out = new Map<number, Matchup>()
  for (const o of findObjects(objs, ['cid', 'vsWr', 'n'])) {
    const r = resolve(o) as Record<string, unknown>
    const championId = num(r.cid)
    const vsWr = num(r.vsWr)
    if (championId && vsWr > 0) out.set(championId, { championId, winRate: 100 - vsWr, games: num(r.n) })
  }
  if (out.size === 0) throw new Error('lolalytics: no matchups decoded')
  return [...out.values()]
}

/** How every champion played in `lane` does against `opponent` in that lane. */
export async function fetchCounters(opponent: ChampionInfo, lane: string): Promise<Matchup[]> {
  const l = LANE_PARAM[lane] ?? lane
  const q = new URLSearchParams({ lane: l, vslane: l, tier: 'emerald_plus' })
  // A pick turn is about 30 seconds; give up early enough to still use the fallback.
  const res = await fetch(`https://lolalytics.com/lol/${champSlug(opponent)}/counters/?${q}`, {
    headers: BROWSER_HEADERS,
    signal: AbortSignal.timeout(8000)
  })
  if (!res.ok) throw new Error(`lolalytics ${res.status}`)
  return parseCountersHtml(await res.text())
}
