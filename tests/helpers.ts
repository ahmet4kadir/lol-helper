import type { LivePlayer, LiveSnapshot } from '@shared/types'

export const player = (riotId: string, team: 'ORDER' | 'CHAOS', position: string, over: Partial<LivePlayer> = {}): LivePlayer => ({
  riotId, team, position, championName: '', rawChampionName: '', level: 1, isDead: false, respawnTimer: 0, items: [], kills: 0, deaths: 0, assists: 0,
  creepScore: 0, wardScore: 0, spell1: '', spell2: '', spell1Key: '', spell2Key: '', ...over
})

export const snapshot = (gameTime: number, over: Partial<LiveSnapshot> = {}): LiveSnapshot => ({
  gameTime, gameMode: 'CLASSIC', mapNumber: 11, activePlayer: { riotId: 'Me#TR1', level: 1, currentGold: 0 },
  players: [player('Me#TR1', 'ORDER', 'JUNGLE'), player('Foe#TR1', 'CHAOS', 'JUNGLE')], events: [], ...over
})
