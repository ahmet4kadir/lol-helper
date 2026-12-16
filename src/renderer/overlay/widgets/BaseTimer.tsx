import type { ChampionDetail, ChampionInfo, ItemInfo, LivePlayer, LiveSnapshot } from '@shared/types'
import {
  BOOTS_MS,
  HOMEGUARD_DECAY_SEC,
  HOMEGUARD_EARLY,
  HOMEGUARD_LATE,
  HOMEGUARD_LATE_AT,
  HOMEGUARD_RESPAWN,
  LANE_DISTANCE,
  RECALL_SEC
} from '@shared/gameConstants'
import { champIcon } from '../../hooks/useAppState'
import type { ReturnInfo } from '../useReturnTimers'
import { fmtTime, lanePairs, LANE_SHORT } from '../lanes'

/**
 * Out-of-combat move speed: (base + flat from boots) × (1 + Σ percent from items).
 * Flat and percent values come from Data Dragon item stats; boots are unique so
 * only the biggest flat bonus counts. Passives described only in item text
 * (e.g. Dead Man's Plate stacks) are not visible to the API and are ignored.
 */
export function moveSpeed(p: LivePlayer, d: ChampionDetail | undefined, items: Record<number, ItemInfo>): number {
  const base = d?.moveSpeed ?? 340
  let flat = 0
  let pct = 0
  for (const it of p.items) {
    const info = items[it.itemID]
    flat = Math.max(flat, info?.msFlat ?? BOOTS_MS[it.itemID] ?? 0)
    pct += (info?.msPct ?? 0) * it.count
  }
  return Math.round((base + flat) * (1 + pct))
}

/** The game's soft cap: speed above 415 and 490 counts less. */
function softCap(ms: number): number {
  if (ms > 490) return ms * 0.5 + 230
  if (ms > 415) return ms * 0.8 + 83
  return ms
}

/** Seconds from "starts recalling" to "back in lane" for this enemy. */
export function travelTime(
  p: LivePlayer,
  lane: string,
  d: ChampionDetail | undefined,
  items: Record<number, ItemInfo>,
  /** Extra units to travel because of destroyed turrets (negative when their own turrets fell). */
  laneShift = 0,
  gameTime = 0,
  /** Walking back after a death instead of a recall. */
  respawned = false
): { recall: number; travel: number; ms: number } {
  const dist = Math.max(2000, (LANE_DISTANCE[lane] ?? LANE_DISTANCE.MIDDLE) + laneShift)
  const ms = moveSpeed(p, d, items)
  const late = gameTime >= HOMEGUARD_LATE_AT
  const hg = late ? HOMEGUARD_LATE : respawned ? { from: HOMEGUARD_RESPAWN, to: HOMEGUARD_RESPAWN } : HOMEGUARD_EARLY
  const first = softCap(ms * (1 + (hg.from + hg.to) / 2)) * HOMEGUARD_DECAY_SEC
  const travel = first >= dist ? HOMEGUARD_DECAY_SEC * (dist / first) : HOMEGUARD_DECAY_SEC + (dist - first) / softCap(ms * (1 + hg.to))
  return { recall: RECALL_SEC, travel: Math.max(5, Math.round(travel)), ms }
}

/**
 * Base-to-lane timer: click "Recall" when an enemy starts recalling, "At base"
 * if they are already there. Travel time comes from the champion's base move
 * speed plus their boots. Dead enemies and fresh respawns are tracked
 * automatically through the shared return timers.
 */
export function BaseTimer({
  live,
  champions,
  champDetails,
  items,
  info,
  shifts,
  start,
  clear
}: {
  live: LiveSnapshot
  champions: Record<number, ChampionInfo>
  champDetails: Record<number, ChampionDetail>
  items: Record<number, ItemInfo>
  info: Record<string, ReturnInfo>
  shifts: Record<'ORDER' | 'CHAOS', Record<string, number>>
  start: (riotId: string, seconds: number) => void
  clear: (riotId: string) => void
}) {
  const champOf = (p: LivePlayer) => Object.values(champions).find((c) => c.key === p.rawChampionName.replace('game_character_displayname_', ''))
  const enemies = lanePairs(live)
    .map((x) => ({ lane: x.lane, p: x.enemy }))
    .filter((x): x is { lane: string; p: LivePlayer } => !!x.p)

  return (
    <div className="base">
      {enemies.map(({ lane, p }) => {
        const c = champOf(p)
        const d = c ? champDetails[c.id] : undefined
        const shift = shifts[p.team][lane] ?? 0
        const { recall, travel, ms } = travelTime(p, lane, d, items, shift, live.gameTime)
        const r = info[p.riotId]
        return (
          <div key={p.riotId} className="base-row">
            <span className="lane">{LANE_SHORT[lane]}</span>
            {c ? <img className="spell-champ" src={champIcon(c.key)} alt="" title={`${c.name} · ${ms} MS`} /> : <span className="noimg" />}
            <span className="muted mono" style={{ fontSize: 10, width: 30 }}>
              {ms}
            </span>
            <button className="camp" onClick={() => start(p.riotId, recall + travel)} title={`${recall}s recall + ${travel}s travel${shift ? ` (turrets: ${shift > 0 ? '+' : ''}${shift} units)` : ''}`}>
              Recall
            </button>
            <button className="camp" onClick={() => start(p.riotId, travel)} title={`${travel}s travel`}>
              At base
            </button>
            <span
              className={`mono base-time ${r ? (r.laneIn <= 5 ? 'soon' : 'running') : ''}`}
              onClick={() => r && !r.dead && clear(p.riotId)}
              title={r ? (r.dead ? 'dead: respawn + travel' : 'click to clear') : 'full trip'}
            >
              {r ? (r.dead ? `☠ ${fmtTime(r.laneIn)}` : fmtTime(r.laneIn)) : `${recall + travel}s`}
            </span>
          </div>
        )
      })}
    </div>
  )
}
