import type { AppState } from '@shared/types'
import { averages, playerTraits } from '@shared/playerTraits'
import { championRate, metaRate, recentRate, seasonRate, teamRecent, type WinRecord } from '@shared/winRates'
import { champIcon } from '../../hooks/useAppState'
import { rankLabel, tierClass, Traits } from '../../control/PlayerCard'
import { LANE_SHORT } from '../lanes'
import { rosterPairs, type RosterEntry } from '../roster'

function Rate({ label, r, title }: { label: string; r: WinRecord | null; title: string }) {
  if (!r) return null
  return (
    <div title={title}>
      <span className="muted">{label} </span>
      <b style={{ color: r.pct >= 55 ? 'var(--ok)' : r.pct < 45 ? 'var(--red)' : 'inherit' }}>{r.pct}%</b>
      <span className="muted"> {r.games}g</span>
    </div>
  )
}

/** Ten-player table for the loading screen: rank and win rates for the season, the last games and this champion. */
export function PlayersOverlay({ s }: { s: AppState }) {
  const pairs = rosterPairs(s)

  const row = (e: RosterEntry | undefined, lane: string) => {
    if (!e) return <div className="po-row muted">-</div>
    const { champ: c, profile: prof } = e
    const avg = prof ? averages(prof.recent) : null
    const meta = c ? metaRate(s.meta, c.id, lane) : null
    const onChamp = c ? championRate(prof, c.id) : null
    return (
      <div className="po-row">
        {c ? <img src={champIcon(c.key)} alt="" /> : <span className="noimg" />}
        <div style={{ minWidth: 0 }}>
          <div className="ellipsis" title={e.name}>
            {e.name}
          </div>
          <div className={`rank ${tierClass(prof?.solo ?? null)}`}>
            {prof ? rankLabel(prof.solo) : '…'}
            {avg && (
              <span className="muted mono" title="vision/min · deaths/game">
                {' '}
                · 👁{avg.visionPerMin.toFixed(1)} ☠{avg.deaths.toFixed(1)}
              </span>
            )}
          </div>
          {prof && <Traits traits={playerTraits(prof, lane)} max={3} />}
        </div>
        <div className="mono po-stats">
          {prof && (
            <>
              <Rate label="season" r={seasonRate(prof.solo)} title="ranked solo this season" />
              <Rate label="last" r={recentRate(prof)} title="recent games" />
              {onChamp ? <Rate label="champ" r={onChamp} title={`recent games on ${c?.name}`} /> : <div className="muted">new on champ</div>}
            </>
          )}
          {meta !== null && (
            <div className="muted" title={`${c?.name} in this lane, patch ${s.meta?.patch}`}>
              meta {meta.toFixed(1)}%
            </div>
          )}
        </div>
      </div>
    )
  }

  const column = (side: 'ally' | 'enemy') => {
    const team = teamRecent(pairs.map((x) => x[side]?.profile))
    return (
      <div className="po-col">
        <div className="camp-head" style={{ color: side === 'ally' ? 'var(--blue)' : 'var(--red)' }}>
          {side === 'ally' ? 'Your team' : 'Enemy team'}
          {team && (
            <span className="mono" title={`average recent win rate of ${team.known} players`}>
              {' '}
              · {team.pct}%
            </span>
          )}
        </div>
        {pairs.map((x) => (
          <div key={x.lane} className="po-lane">
            <span className="lane">{LANE_SHORT[x.lane]}</span>
            {row(x[side], x.lane)}
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="po">
      {column('ally')}
      {column('enemy')}
    </div>
  )
}
