import { CAMPS, type CampDef } from '@shared/gameConstants'
import { campStatus, type CampKills } from '@shared/jungle'
import { fmtTime } from '../lanes'

/**
 * Manual jungle camp timers. Click a camp the moment it dies: the button turns
 * into a respawn countdown. Right-click clears. Before a camp exists its button
 * shows the first spawn.
 */
export function CampTimers({
  gameTime,
  gameMode,
  kills,
  mark,
  clear
}: {
  gameTime: number
  gameMode: string
  kills: CampKills
  mark: (id: string) => void
  clear: (id: string) => void
}) {
  const render = (c: CampDef) => {
    const s = campStatus(c, kills, gameTime, gameMode)
    const label = s.state === 'pending' || s.state === 'dead' ? fmtTime(s.left) : s.state === 'up' ? 'UP' : s.state === 'waiting' ? 'dead' : '-'
    const cls = `camp ${s.state === 'dead' && s.left <= 15 ? 'soon' : s.state === 'waiting' ? 'dead' : s.state === 'unknown' ? '' : s.state}`
    return (
      <button
        key={c.id}
        className={cls}
        onClick={() => mark(c.id)}
        onContextMenu={(e) => {
          e.preventDefault()
          clear(c.id)
        }}
        title={`${c.label} · click = died now · right-click = clear`}
      >
        <span className="camp-name">{c.short}</span>
        <span className="camp-time mono">{label}</span>
      </button>
    )
  }

  const blue = CAMPS.filter((c) => c.side === 'blue')
  const red = CAMPS.filter((c) => c.side === 'red')
  const river = CAMPS.filter((c) => c.side === 'river')
  return (
    <div className="camps">
      <div className="camp-col">
        <div className="camp-head" style={{ color: 'var(--blue)' }}>
          Blue side
        </div>
        {blue.map(render)}
      </div>
      <div className="camp-col">
        <div className="camp-head" style={{ color: 'var(--red)' }}>
          Red side
        </div>
        {red.map(render)}
      </div>
      <div className="camp-col">
        <div className="camp-head">River</div>
        {river.map(render)}
      </div>
    </div>
  )
}
