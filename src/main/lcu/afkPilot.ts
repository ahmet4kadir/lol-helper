import type { AppState, ChampBuild, ChampSelectAction, ChampionInfo } from '@shared/types'
import { chooseBan, choosePick, laneOpponent, myLaneOf, takenChampions, type Choice, type Matchup } from '@shared/afk'
import type { LcuConnector } from './connector'
import { champSelectAction } from './champSelectActions'
import { applyRunes, applySpells } from './loadout'

export interface AfkDeps {
  lcu: Pick<LcuConnector, 'request'>
  getState: () => AppState
  fetchCounters: (opponent: ChampionInfo, lane: string) => Promise<Matchup[]>
  fetchBuild: (champ: ChampionInfo, lane: string) => Promise<ChampBuild>
  defaultLane: (championId: number) => string
  log: (text: string) => void
  /** Time between hovering and locking, so somebody at the desk can step in. */
  lockDelayMs?: number
}

const MAX_TRIES = 5
const message = (e: unknown): string => (e as Error).message
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * AFK mode: plays the local player's own ban and pick turns through the
 * client's champ select endpoints, then sets spells and runes. Call `tick`
 * on every champ select change; it does nothing unless it is our turn.
 */
export class AfkPilot {
  private busy = false
  /** Bumped when champ select ends, so work from an old one stops. */
  private session = 0
  private handled = new Set<number>()
  private mastery: Promise<Map<number, number>> | null = null

  constructor(private readonly d: AfkDeps) {}

  tick(): void {
    const s = this.d.getState()
    if (!s.champSelect) {
      this.session++
      this.handled.clear()
      this.mastery = null
      return
    }
    const a = s.champSelect.myAction
    if (!s.afk.enabled || this.busy || !a || this.handled.has(a.id)) return
    // While declaring intent (PLANNING) nothing can be locked yet.
    if (s.champSelect.timerPhase !== 'BAN_PICK' || (a.type !== 'ban' && a.type !== 'pick')) return
    this.busy = true
    const session = this.session
    this.turn(a, session)
      .catch((e) => this.d.log(`Failed: ${message(e)}`))
      .finally(() => {
        this.busy = false
        // Switched off mid-turn: leave the turn open so switching back on resumes it.
        if (session === this.session && this.d.getState().afk.enabled) this.handled.add(a.id)
        this.tick()
      })
  }

  private async turn(a: ChampSelectAction, session: number): Promise<void> {
    const { getState, log, lcu } = this.d
    const enabled = (): boolean => session === this.session && getState().afk.enabled
    const myTurn = (): boolean => enabled() && getState().champSelect?.myAction?.id === a.id
    const name = (id: number): string => getState().champions[id]?.name ?? String(id)
    const allowed = await this.allowedIds(a.type)
    const failed = new Set<number>()
    const free = (id: number): boolean => {
      const cs = getState().champSelect
      return !!cs && !failed.has(id) && (!allowed || allowed.has(id)) && !takenChampions(cs).has(id)
    }

    for (let i = 0; i < MAX_TRIES && myTurn(); i++) {
      const before = getState().champSelect?.myAction?.championId ?? 0
      const choice = a.type === 'ban' ? this.ban(free) : await this.pick(free)
      if (!myTurn()) return
      if (!choice) break
      const id = choice.championId
      try {
        await champSelectAction(lcu, id, false, a.id)
        const left = getState().champSelect?.timeLeftMs ?? 0
        await sleep(Math.min(this.d.lockDelayMs ?? 3000, Math.max(0, left - 5000)))
        if (!myTurn()) return
        const shown = getState().champSelect?.myAction?.championId ?? 0
        if (shown && shown !== id && shown !== before) {
          log(`You chose ${name(shown)} yourself, leaving this ${a.type} to you`)
          return
        }
        if (!free(id)) continue // banned or taken while we waited
        await champSelectAction(lcu, id, true, a.id)
      } catch (e) {
        failed.add(id)
        log(`Could not ${a.type} ${name(id)}: ${message(e)}`)
        continue
      }
      log(`${a.type === 'ban' ? 'Banned' : 'Picked'} ${name(id)} (${choice.reason})`)
      if (a.type === 'pick') await this.loadout(id, enabled)
      return
    }
    if (myTurn()) log(`Nothing available to ${a.type}, this turn needs you`)
  }

  /** What the client itself lets us ban or pick (owned, not disabled, not banned). Null when it does not say. */
  private async allowedIds(type: string): Promise<Set<number> | null> {
    const path = `/lol-champ-select/v1/${type === 'ban' ? 'bannable' : 'pickable'}-champion-ids`
    const ids = await this.d.lcu.request<number[]>('GET', path).catch(() => null)
    return Array.isArray(ids) && ids.length ? new Set(ids) : null
  }

  private ban(free: (id: number) => boolean): Choice | null {
    const s = this.d.getState()
    return s.champSelect && chooseBan(s.afk.config, s.champSelect, s.meta, myLaneOf(s.champSelect), free)
  }

  private async pick(free: (id: number) => boolean): Promise<Choice | null> {
    const s = this.d.getState()
    if (!s.champSelect) return null
    const { config } = s.afk
    const lane = myLaneOf(s.champSelect)
    const opponent = config.mode === 'counter' ? laneOpponent(s.champSelect, s.champions, s.meta, lane) : null
    const [matchups, mastery] = await Promise.all([
      opponent
        ? this.d.fetchCounters(opponent, lane).catch((e): Matchup[] => {
            this.d.log(`Matchup data failed: ${message(e)}`)
            return []
          })
        : [],
      this.loadMastery()
    ])
    return choosePick({ config, meta: s.meta, lane, opponent, matchups, mastery, free })
  }

  private loadMastery(): Promise<Map<number, number>> {
    this.mastery ??= this.d.lcu
      .request<{ championId: number; championPoints: number }[]>('GET', '/lol-champion-mastery/v1/local-player/champion-mastery')
      .then((rows) => new Map((rows ?? []).map((m) => [m.championId, m.championPoints] as const)))
      .catch((e) => {
        this.d.log(`Mastery could not be read: ${message(e)}`)
        this.mastery = null
        return new Map<number, number>()
      })
    return this.mastery
  }

  /** Sets the build's spells and runes for a locked champion. Returns what happened, which is also logged. */
  async loadout(championId: number, enabled: () => boolean = () => true): Promise<string[]> {
    const { getState, lcu } = this.d
    const done: string[] = []
    const log = (text: string): void => {
      done.push(text)
      this.d.log(text)
    }
    const s = getState()
    const champ = s.champions[championId]
    const me = s.champSelect?.myTeam.find((p) => p.isSelf)
    if (!champ || !me) return done
    const lane = me.assignedPosition || this.d.defaultLane(championId) || champ.roles[0] || 'middle'
    let build: ChampBuild
    try {
      build = await this.d.fetchBuild(champ, lane).catch(() => this.d.fetchBuild(champ, lane))
    } catch (e) {
      log(`Spells and runes not set, no build data: ${message(e)}`)
      return done
    }
    const step = async (label: string, run: () => Promise<void>): Promise<void> => {
      if (!enabled()) return
      await run().then(
        () => log(`${label} set for ${champ.name}`),
        (e) => log(`${label} not set: ${message(e)}`)
      )
    }
    await step('Summoner spells', () => applySpells(lcu, build.summoners.ids, me))
    await step('Runes', () => applyRunes(lcu, build.runes, s.runes))
    return done
  }
}
