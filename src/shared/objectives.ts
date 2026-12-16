import { DRAKES_FOR_SOUL, ELDER_RESPAWN, GRUBS_PER_CAMP, OBJECTIVES, SWIFTPLAY_OBJECTIVES, type ObjectiveDef } from './gameConstants'
import type { LiveEvent, LivePlayer, LiveSnapshot } from './types'

export interface ObjectiveRow {
  id: string
  label: string
  /** Seconds until it spawns; 0 or less = up now. */
  left: number
  /** Extra info, e.g. "leaves in 2:10" seconds for one-time camps that are up. */
  leavesIn?: number
}

/** Team that got credit for an event. Riot sends the killer's name without the #tag in some versions. */
function teamOf(e: LiveEvent, players: LivePlayer[]): LivePlayer['team'] | null {
  const names = [e.KillerName, ...((e.Assisters as unknown[]) ?? [])].map((n) => String(n ?? ''))
  for (const n of names) {
    const p = players.find((x) => x.riotId === n || x.riotId.split('#')[0] === n)
    if (p) return p.team
  }
  return null
}

/** Elemental drakes per team; Elder kills are not counted. */
export function drakeCount(live: LiveSnapshot): Record<LivePlayer['team'], number> {
  const out = { ORDER: 0, CHAOS: 0 }
  for (const e of live.events) {
    if (e.name !== 'DragonKill' || e.DragonType === 'Elder') continue
    const t = teamOf(e, live.players)
    if (t) out[t]++
  }
  return out
}

/**
 * Epic monster timers from the kill events in the live data. Objectives that
 * are gone for good are left out. Only Summoner's Rift has them.
 */
export function objectiveRows(live: LiveSnapshot): ObjectiveRow[] {
  if (live.mapNumber !== 11) return []
  const t = live.gameTime
  const defs: ObjectiveDef[] = live.gameMode === 'SWIFTPLAY' ? SWIFTPLAY_OBJECTIVES : OBJECTIVES
  const rows: ObjectiveRow[] = []
  for (const o of defs) {
    const kills = live.events.filter((e) => e.name === o.killEvent && (!o.dragonType || e.DragonType === o.dragonType)).map((e) => e.time)
    const last = kills.length ? Math.max(...kills) : undefined
    let label = o.label
    let next = o.firstSpawn
    if (last !== undefined) {
      if (o.id === 'grubs') {
        // One event per grub. Teams rarely leave one alive, so a quiet minute also means the camp is done.
        if (kills.length >= GRUBS_PER_CAMP || t - last > 60) continue
      } else if (o.respawn <= 0) continue
      else next = last + o.respawn
    }
    if (o.id === 'dragon') {
      const n = drakeCount(live)
      if (Math.max(n.ORDER, n.CHAOS) >= DRAKES_FOR_SOUL) {
        label = 'Elder Dragon'
        next = (last ?? t) + ELDER_RESPAWN
      }
    }
    if (o.until !== undefined && t >= o.until) continue
    const left = next - t
    rows.push({ id: o.id, label, left, leavesIn: left <= 0 && o.until !== undefined ? o.until - t : undefined })
  }
  return rows
}
