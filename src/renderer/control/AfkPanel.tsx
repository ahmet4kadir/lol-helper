import type { AppState, ChampionInfo } from '@shared/types'
import { MAX_AFK_CHAMPIONS, type AfkConfig } from '@shared/afk'
import { champIcon } from '../hooks/useAppState'

/** Up to three champions in priority order. */
function ChampionSlots({
  label,
  ids,
  champions,
  onChange
}: {
  label: string
  ids: number[]
  champions: ChampionInfo[]
  onChange: (ids: number[]) => void
}) {
  const slots = Array.from({ length: Math.min(ids.length + 1, MAX_AFK_CHAMPIONS) }, (_, i) => ids[i] ?? 0)
  return (
    <div className="afk-slots">
      {slots.map((id, i) => {
        const c = champions.find((x) => x.id === id)
        return (
          <label key={i}>
            <span className="muted">{i + 1}.</span>
            {c ? <img src={champIcon(c.key)} alt="" /> : <span className="noimg" />}
            <select
              aria-label={`${label} ${i + 1}`}
              value={id}
              onChange={(e) => onChange(slots.map((x, k) => (k === i ? Number(e.target.value) : x)).filter((x) => x > 0))}
            >
              <option value={0}>-</option>
              {champions
                .filter((x) => x.id === id || !ids.includes(x.id))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          </label>
        )
      })}
    </div>
  )
}

export function AfkPanel({ s }: { s: AppState }) {
  const { enabled, config, log } = s.afk
  const champions = Object.values(s.champions).sort((a, b) => a.name.localeCompare(b.name))
  const set = (p: Partial<AfkConfig>) => window.helper.setAfkConfig({ ...config, ...p })
  const counter = config.mode === 'counter'
  return (
    <div className="afk">
      <section className="team">
        <h2>Auto accept</h2>
        <div className="afk-row">
          <button className={s.autoAccept ? '' : 'primary'} onClick={() => window.helper.setAutoAccept(!s.autoAccept)}>
            {s.autoAccept ? 'Turn off' : 'Turn on'}
          </button>
          <span>{s.autoAccept ? 'On: matches are accepted two seconds after they are found.' : 'Off'}</span>
        </div>
        <div className="muted afk-note">
          Works with or without AFK mode and stays on until you turn it off. Decline in those two seconds and it leaves the match alone.
          The rules note below applies to it too.
        </div>
      </section>

      <section className="team">
        <h2>AFK mode</h2>
        <div className="afk-row">
          <button className={enabled ? '' : 'primary'} onClick={() => window.helper.setAfkEnabled(!enabled)}>
            {enabled ? 'Turn off' : 'Turn on'}
          </button>
          <span>{enabled ? 'On: your champ select turns are played for you until the game starts.' : 'Off'}</span>
        </div>
        <div className="warn-text afk-note">
          Riot&apos;s rules are against apps that act or decide for the player, and penalties go up to a permanent ban. Use it at your own risk.
          Being AFK once the game starts is punished separately.
        </div>
      </section>

      <section className="team">
        <h2>Pick</h2>
        <div className="afk-row">
          <button className={counter ? '' : 'primary'} onClick={() => set({ mode: 'list' })}>
            Priority list
          </button>
          <button className={counter ? 'primary' : ''} onClick={() => set({ mode: 'counter' })}>
            Counter pick
          </button>
        </div>
        <div className="muted afk-note">
          {counter
            ? 'Best win rate into the enemy laner among champions you have mastery on. If the laner has not picked yet, or nothing you play wins the matchup, the list below is used.'
            : 'The first champion that is not banned or taken. If none is left: your most mastered champion for the lane.'}
        </div>
        {counter && (
          <label className="afk-row">
            Minimum mastery points
            <input
              key={config.minMastery}
              type="number"
              min={0}
              step={1000}
              defaultValue={config.minMastery}
              onBlur={(e) => set({ minMastery: Number(e.target.value) })}
            />
          </label>
        )}
        <ChampionSlots label="Pick" ids={config.picks} champions={champions} onChange={(picks) => set({ picks })} />
      </section>

      <section className="team">
        <h2>Ban</h2>
        <div className="muted afk-note">
          In order. If none is available: the strongest champion in your lane this patch. Never a teammate&apos;s hover.
        </div>
        <ChampionSlots label="Ban" ids={config.bans} champions={champions} onChange={(bans) => set({ bans })} />
      </section>

      <section className="team">
        <h2>What it did</h2>
        {log.length === 0 && <div className="muted">Nothing yet.</div>}
        {[...log].reverse().map((l, i) => (
          <div key={log.length - i} className="advice">
            <span className="muted mono">{new Date(l.at).toLocaleTimeString()}</span> {l.text}
          </div>
        ))}
      </section>
    </div>
  )
}
