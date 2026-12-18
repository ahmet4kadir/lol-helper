import { inferLanes } from '@shared/analysis'
import type { AppState, ChampionInfo, LoadingPlayer, PlayerProfile } from '@shared/types'
import { LANE_ORDER, lanePairs } from './lanes'

export interface RosterEntry {
  name: string
  champ?: ChampionInfo
  profile?: PlayerProfile
}
export interface RosterPair {
  lane: string
  ally?: RosterEntry
  enemy?: RosterEntry
}

/**
 * All ten players by lane. In game they come from the live data; on the
 * loading screen, before that API answers, from the client's game session.
 */
export function rosterPairs(s: Pick<AppState, 'live' | 'loading' | 'champions' | 'profiles' | 'livePuuids' | 'mePuuid'>): RosterPair[] {
  if (s.live && s.live.players.length > 0) {
    const champOf = (raw: string) => Object.values(s.champions).find((c) => c.key === raw.replace('game_character_displayname_', ''))
    return lanePairs(s.live).map(({ lane, ally, enemy }) => {
      const entry = (p: typeof ally): RosterEntry | undefined => {
        if (!p) return undefined
        const champ = champOf(p.rawChampionName)
        // Until the Riot ID lookup is done, the loading roster already knows who plays what.
        const puuid = s.livePuuids[p.riotId] ?? s.loading.find((l) => l.team === p.team && l.championId === champ?.id)?.puuid ?? ''
        return { name: p.riotId, champ, profile: s.profiles[puuid] }
      }
      return { lane, ally: entry(ally), enemy: entry(enemy) }
    })
  }
  const myTeam = s.loading.find((p) => p.puuid && p.puuid === s.mePuuid)?.team ?? 'ORDER'
  const byLane = (players: LoadingPlayer[]): Record<string, RosterEntry> => {
    const known = players.length > 0 && players.every((p) => p.position) && new Set(players.map((p) => p.position)).size === players.length
    const lanes = known ? players.map((p) => p.position) : inferLanes(players.map((p) => s.champions[p.championId])).map((l) => l.toUpperCase())
    const out: Record<string, RosterEntry> = {}
    const rest: RosterEntry[] = []
    players.forEach((p, i) => {
      const profile = s.profiles[p.puuid]
      const champ = s.champions[p.championId]
      // Which names are hidden is only known once the live API lists the players; until then, champions.
      const e = { name: (p.puuid === s.mePuuid && profile?.riotId) || champ?.name || '…', champ, profile }
      if (lanes[i] && !out[lanes[i]]) out[lanes[i]] = e
      else rest.push(e)
    })
    for (const lane of LANE_ORDER) if (!out[lane] && rest.length) out[lane] = rest.shift()!
    return out
  }
  const ally = byLane(s.loading.filter((p) => p.team === myTeam))
  const enemy = byLane(s.loading.filter((p) => p.team !== myTeam))
  return LANE_ORDER.map((lane) => ({ lane, ally: ally[lane], enemy: enemy[lane] }))
}
