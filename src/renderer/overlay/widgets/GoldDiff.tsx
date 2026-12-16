import type { ItemInfo, LiveSnapshot } from '@shared/types'
import { fmtGold, itemGold, lanePairs } from '../lanes'
import { TREND_SEC } from '../useGoldTrend'

/**
 * Gold difference laid out to sit in the middle column of the Tab scoreboard:
 * five evenly spaced rows (one per lane pair, same order as the scoreboard)
 * and the team total above. Resize the box in edit mode so the rows line up
 * with the scoreboard rows. Enemy unspent gold is not exposed by the API, so
 * all figures are item value. The small number under the total is how much it
 * moved over the last few minutes.
 */
export function GoldDiff({
  live,
  items,
  trend,
  editMode
}: {
  live: LiveSnapshot
  items: Record<number, ItemInfo>
  trend: number | null
  editMode: boolean
}) {
  const pairs = lanePairs(live)
  const allyTotal = pairs.reduce((a, p) => a + (p.ally ? itemGold(p.ally, items) : 0), 0)
  const enemyTotal = pairs.reduce((a, p) => a + (p.enemy ? itemGold(p.enemy, items) : 0), 0)
  const teamDiff = allyTotal - enemyTotal
  return (
    <div className={`goldsb ${editMode ? 'calibrating' : ''}`}>
      <div className={`goldsb-total mono ${teamDiff >= 0 ? 'pos' : 'neg'}`} title={`${allyTotal.toLocaleString()} vs ${enemyTotal.toLocaleString()} item gold`}>
        {fmtGold(teamDiff)}
        {trend !== null && trend !== 0 && (
          <div className={`goldsb-trend ${trend > 0 ? 'pos' : 'neg'}`} title={`change over the last ${TREND_SEC / 60} minutes`}>
            {trend > 0 ? '▲' : '▼'} {fmtGold(Math.abs(trend)).slice(1)}
          </div>
        )}
      </div>
      <div className="goldsb-rows">
        {pairs.map((p) => {
          const a = p.ally ? itemGold(p.ally, items) : 0
          const e = p.enemy ? itemGold(p.enemy, items) : 0
          const d = a - e
          return (
            <div key={p.lane} className="goldsb-row mono" title={`${a.toLocaleString()} vs ${e.toLocaleString()}`}>
              <span className={`diff ${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}`}>
                {fmtGold(d)}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
