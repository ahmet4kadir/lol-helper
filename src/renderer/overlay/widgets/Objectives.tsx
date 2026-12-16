import { objectiveRows } from '@shared/objectives'
import type { LiveSnapshot } from '@shared/types'
import { fmtTime } from '../lanes'

/** Epic monster timers, fully automatic from Live Client kill events. No clicking needed. */
export function Objectives({ live }: { live: LiveSnapshot }) {
  const rows = objectiveRows(live)
  return (
    <div className="objs">
      {rows.length === 0 && <div className="muted">-</div>}
      {rows.map((o) => (
        <div key={o.id} className={`obj ${o.left <= 0 ? 'up' : o.left <= 60 ? 'soon' : ''}`}>
          <span>{o.label}</span>
          <span className="mono" title={o.leavesIn !== undefined ? `despawns in ${fmtTime(o.leavesIn)}` : undefined}>
            {o.left > 0 ? fmtTime(o.left) : o.leavesIn !== undefined ? `UP · ${fmtTime(o.leavesIn)}` : 'UP'}
          </span>
        </div>
      ))}
    </div>
  )
}
