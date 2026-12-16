import type { LoadingPlayer } from '@shared/types'

/** The part of /lol-gameflow/v1/session we use. Present from the loading screen on. */
export interface RawGameSession {
  gameData?: { teamOne?: RawMember[]; teamTwo?: RawMember[] }
}

interface RawMember {
  puuid?: string
  championId?: number
  selectedPosition?: string
}

const POSITIONS = new Set(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'])

/** Both teams as the client knows them while the game is still loading. Team one is the blue side. */
export function parseGameSession(raw: RawGameSession | null): LoadingPlayer[] {
  const side = (members: RawMember[] | undefined, team: LoadingPlayer['team']): LoadingPlayer[] =>
    (members ?? [])
      .filter((m) => m.puuid || m.championId)
      .map((m) => {
        const pos = (m.selectedPosition ?? '').toUpperCase()
        return { puuid: m.puuid ?? '', championId: m.championId ?? 0, team, position: POSITIONS.has(pos) ? pos : '' }
      })
  return [...side(raw?.gameData?.teamOne, 'ORDER'), ...side(raw?.gameData?.teamTwo, 'CHAOS')]
}
