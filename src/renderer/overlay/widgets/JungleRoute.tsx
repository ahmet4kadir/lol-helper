import { firstClear, inFirstClear, nextCamps, objectiveCall, type CampKills, type LaneChamps } from '@shared/jungle'
import { objectiveRows } from '@shared/objectives'
import type { ChampionInfo, LivePlayer, LiveSnapshot } from '@shared/types'
import { fmtTime, lanePairs, mySide } from '../lanes'

/** The local player jungles when their position says so, or when they brought Smite. */
export function isJungler(live: LiveSnapshot): boolean {
  const me = live.players.find((p) => p.riotId === live.activePlayer?.riotId)
  return me?.position === 'JUNGLE' || me?.spell1Key === 'SummonerSmite' || me?.spell2Key === 'SummonerSmite'
}

/**
 * Route suggestion for the jungler: the first clear step by step, afterwards
 * the next camps that are up, plus the epic monster to play around. Clicking a
 * camp marks it dead, the same as in the camp timers.
 */
export function JungleRoute({
  live,
  champions,
  kills,
  mark
}: {
  live: LiveSnapshot
  champions: Record<number, ChampionInfo>
  kills: CampKills
  mark: (id: string) => void
}) {
  const t = live.gameTime
  const champOf = (p?: LivePlayer) =>
    p ? Object.values(champions).find((c) => c.key === p.rawChampionName.replace('game_character_displayname_', '')) : undefined
  const lanes: Record<string, LaneChamps> = {}
  for (const x of lanePairs(live)) lanes[x.lane] = { ally: champOf(x.ally), enemy: champOf(x.enemy) }
  const route = firstClear(mySide(live), lanes)
  const call = objectiveCall(objectiveRows(live))
  const clearing = inFirstClear(route, kills, t)
  const current = route.camps.findIndex((c) => kills[c.id] === undefined)

  return (
    <div className="route">
      {clearing ? (
        <>
          <div className="route-head">
            First clear → {route.finish === 'top' ? 'top' : 'bot'} <span className="muted">· {route.reason}</span>
          </div>
          <div className="route-steps">
            {route.camps.map((c, i) => (
              <button key={c.id} className={`camp ${kills[c.id] !== undefined ? 'done' : i === current ? 'up' : ''}`} onClick={() => mark(c.id)} title={`${c.label} · click = cleared`}>
                <span className="camp-name">
                  {i + 1}. {c.short}
                </span>
                <span className="camp-time mono">{kills[c.id] === undefined && t < c.firstSpawn ? fmtTime(c.firstSpawn - t) : ''}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="route-head">Next camps</div>
          <div className="route-steps">
            {nextCamps(route, kills, t, live.gameMode).map(({ camp, left }) => (
              <button key={camp.id} className={`camp ${left <= 0 ? 'up' : left <= 15 ? 'soon' : 'dead'}`} onClick={() => mark(camp.id)} title={`${camp.label} · click = cleared`}>
                <span className="camp-name">{camp.short}</span>
                <span className="camp-time mono">{left > 0 ? fmtTime(left) : 'UP'}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {call && (
        <div className="route-call">
          {call.label} {call.left > 0 ? `in ${fmtTime(call.left)}` : 'is up'}: be {call.side === 'top' ? 'top' : 'bot'} side
        </div>
      )}
    </div>
  )
}
