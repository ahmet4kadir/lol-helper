import { CAMPS, campRespawn, type CampDef } from './gameConstants'
import type { ObjectiveRow } from './objectives'
import type { ChampionInfo } from './types'

/** Camp id -> game time it was marked dead. */
export type CampKills = Record<string, number>

export interface CampStatus {
  /** pending = first spawn ahead, up = known alive, dead = respawning, waiting = needs the other scuttle dead first, unknown = never marked. */
  state: 'pending' | 'up' | 'dead' | 'waiting' | 'unknown'
  /** Seconds until it is up (pending and dead). */
  left: number
}

const CAMP = Object.fromEntries(CAMPS.map((c) => [c.id, c])) as Record<string, CampDef>

/**
 * Scuttles: the respawn starts only after both first ones are dead, and from
 * then on a single one is on the map, on a random side. Both buttons share it.
 */
export function campStatus(c: CampDef, kills: CampKills, t: number, gameMode: string): CampStatus {
  if (t < c.firstSpawn) return { state: 'pending', left: c.firstSpawn - t }
  let killed: number | undefined = kills[c.id]
  if (c.side === 'river') {
    const both = CAMPS.filter((x) => x.side === 'river').map((x) => kills[x.id])
    if (both.every((k) => k !== undefined)) killed = Math.max(...(both as number[]))
    else if (killed !== undefined) return { state: 'waiting', left: 0 }
  }
  if (killed === undefined) return { state: 'unknown', left: 0 }
  const left = killed + campRespawn(c, gameMode) - t
  return left > 0 ? { state: 'dead', left } : { state: 'up', left: 0 }
}

export type MapSide = 'top' | 'bottom'

/** How rewarding a lane is to gank: our setup there, plus an immobile carry to kill. */
function gankValue(ally: ChampionInfo | undefined, enemy: ChampionInfo | undefined): number {
  let v = 0
  if (ally?.compTags.includes('cc')) v += 1
  if (ally?.compTags.includes('engage')) v += 1
  if (enemy?.compTags.includes('hypercarry')) v += 1
  return v
}

export interface LaneChamps {
  ally?: ChampionInfo
  enemy?: ChampionInfo
}

export interface JungleRoute {
  /** Side of the map the first clear ends on. */
  finish: MapSide
  reason: string
  /** Full first clear: six camps, then the scuttle on the finishing side. */
  camps: CampDef[]
}

/**
 * First-clear suggestion: a standard full clear that ends on the side with the
 * better gank. The blue team's blue buff is on the top half, the red team's on
 * the bottom half.
 */
export function firstClear(team: 'ORDER' | 'CHAOS', lanes: Record<string, LaneChamps>): JungleRoute {
  const value = (lane: string) => gankValue(lanes[lane]?.ally, lanes[lane]?.enemy)
  const top = value('TOP')
  // Two allies can set up the gank; the better one counts.
  const bottom = Math.max(value('BOTTOM'), value('UTILITY'))
  const finish: MapSide = top > bottom ? 'top' : 'bottom'
  const lane = finish === 'top' ? lanes.TOP : value('UTILITY') >= value('BOTTOM') ? lanes.UTILITY : lanes.BOTTOM
  const reason =
    top === bottom ? 'both sides gank equally well, so end near Dragon' : `better gank setup ${finish === 'top' ? 'top' : 'bot'}${lane?.ally ? ` (${lane.ally.name})` : ''}`

  const own = team === 'ORDER' ? 'blue' : 'red'
  const blueHalf: MapSide = team === 'ORDER' ? 'top' : 'bottom'
  const fromBlue = ['blue', 'gromp', 'wolves', 'raptors', 'red', 'krugs']
  const fromRed = ['red', 'krugs', 'raptors', 'wolves', 'blue', 'gromp']
  const order = finish === blueHalf ? fromRed : fromBlue
  return {
    finish,
    reason,
    camps: [...order.map((k) => CAMP[`${own}-${k}`]), CAMP[finish === 'top' ? 'scuttle-top' : 'scuttle-bot']]
  }
}

/** The first clear is over once all six own camps were marked, or by 4:00 at the latest. */
export function inFirstClear(route: JungleRoute, kills: CampKills, t: number): boolean {
  return t < 240 && route.camps.some((c) => c.side !== 'river' && kills[c.id] === undefined)
}

/**
 * Next camps after the first clear: own camps in route order, those that are up
 * first, then by respawn. Camps never marked count as up.
 */
export function nextCamps(route: JungleRoute, kills: CampKills, t: number, gameMode: string, n = 3): { camp: CampDef; left: number }[] {
  return route.camps
    .filter((c) => c.side !== 'river')
    .map((camp) => ({ camp, left: campStatus(camp, kills, t, gameMode).left }))
    .sort((a, b) => a.left - b.left)
    .slice(0, n)
}

const PIT: Record<string, MapSide> = { dragon: 'bottom', elder: 'bottom', grubs: 'top', herald: 'top', baron: 'top' }

/** The epic monster to be near next: spawning within 75 seconds, else one that is up. */
export function objectiveCall(rows: ObjectiveRow[]): { label: string; left: number; side: MapSide } | null {
  const soon = rows.filter((r) => r.left > 0 && r.left <= 75).sort((a, b) => a.left - b.left)[0]
  const pick = soon ?? rows.find((r) => r.left <= 0)
  return pick ? { label: pick.label, left: Math.max(0, pick.left), side: PIT[pick.id] ?? 'bottom' } : null
}
