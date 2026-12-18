import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { initialAppState, type AppState, type ChampionInfo } from '@shared/types'
import { seasonRate, recentRate } from '@shared/winRates'
import { parseGameSession } from '../src/main/lcu/gameSession'
import { parseChampSelect } from '../src/main/lcu/champSelect'
import { mockProfile } from '../src/main/mock'
import { rosterPairs } from '../src/renderer/overlay/roster'
import { ChampSelectPanel } from '../src/renderer/control/ChampSelectPanel'
import { parseChatCommand } from '@shared/chatCommands'
import { PlayersOverlay } from '../src/renderer/overlay/widgets/PlayersOverlay'
import { player, snapshot } from './helpers'

const POS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
const champions = Object.fromEntries(
  Array.from({ length: 10 }, (_, i) => [i + 1, { id: i + 1, key: `C${i + 1}`, name: `Champ${i + 1}`, tags: [], roles: [POS[i % 5].toLowerCase()], compTags: [], damageType: 'AD', attack: 5, magic: 5 } as ChampionInfo])
)
const members = (from: number, pos = true) => POS.map((p, i) => ({ puuid: `p${from + i}`, championId: from + i, selectedPosition: pos ? p : 'NONE' }))
const state = (over: Partial<AppState>): AppState => ({ ...initialAppState, champions, mePuuid: 'p8', ...over })

test('loading roster: my team first, whichever side it is', () => {
  const loading = parseGameSession({ gameData: { teamOne: members(1), teamTwo: members(6) } })
  assert.equal(loading.length, 10)
  const pairs = rosterPairs(state({ loading }))
  assert.deepEqual(pairs.map((x) => [x.lane, x.ally?.champ?.id, x.enemy?.champ?.id]), POS.map((p, i) => [p, i + 6, i + 1]))
})
test('lanes are inferred when the client gives none, and nobody is lost', () => {
  const loading = parseGameSession({ gameData: { teamOne: members(1, false).reverse(), teamTwo: [{ puuid: 'p8', championId: 99 }] } })
  const pairs = rosterPairs(state({ loading }))
  assert.deepEqual(pairs.map((x) => x.enemy?.champ?.id), [1, 2, 3, 4, 5])
  assert.equal(pairs.filter((x) => x.ally).length, 1)
  assert.deepEqual(parseGameSession(null), [])
})
test('in game, profiles are found through the loading roster before the lookup finishes', () => {
  const loading = parseGameSession({ gameData: { teamOne: members(1), teamTwo: members(6) } })
  const live = snapshot(5, { players: [player('Me#TR1', 'ORDER', 'JUNGLE', { rawChampionName: 'game_character_displayname_C2' })] })
  const profiles = { p2: mockProfile('Me#TR1', 'p2') }
  assert.equal(rosterPairs(state({ loading, live, profiles }))[1].ally?.profile?.puuid, 'p2')
})
test('hidden losses are not shown as 100%', () => {
  const r = { queue: '', tier: 'GOLD', division: 'I', lp: 1, wins: 40, losses: 0 }
  assert.equal(seasonRate(r), null)
  assert.deepEqual(seasonRate({ ...r, losses: 60 }), { pct: 40, games: 100 })
  assert.equal(recentRate(undefined), null)
})
test('the table renders on the loading screen without live data', () => {
  const loading = parseGameSession({ gameData: { teamOne: members(1), teamTwo: members(6) } })
  const profiles = Object.fromEntries(loading.map((p) => [p.puuid, mockProfile(`Player${p.puuid}#TR1`, p.puuid)]))
  const meta = { patch: '16.24', fetchedAt: 0, source: 'x', byLane: { top: [{ championId: 1, lane: 'top', winRate: 51.26, pickRate: 1, banRate: 1, games: 1 }] } }
  const html = renderToStaticMarkup(<PlayersOverlay s={state({ loading, profiles, meta })} />)
  assert.equal((html.match(/season /g) ?? []).length, 10)
  assert.match(html, /meta 51\.3%/)
})
test('banned champions leave hovers, intents and count once', () => {
  const cs = parseChampSelect({
    localPlayerCellId: 0,
    myTeam: [{ cellId: 0, championId: 1 }, { cellId: 1, championId: 0, championPickIntent: 2 }, { cellId: 2, championId: 3 }],
    theirTeam: [{ cellId: 5, championId: 0 }],
    bans: { myTeamBans: [1], theirTeamBans: [-1] },
    actions: [[{ id: 1, actorCellId: 5, championId: 2, completed: true, isInProgress: false, type: 'ban' }, { id: 2, actorCellId: 2, championId: 3, completed: false, isInProgress: true, type: 'ban' }]]
  })
  assert.deepEqual([cs.myBans, cs.theirBans], [[1], [2]])
  assert.deepEqual(cs.myTeam.map((p) => [p.championId, p.pickIntentId]), [[0, 0], [0, 0], [3, 0]])
})
test('a name the client hides never shows, in champ select or while loading', () => {
  const champSelect = parseChampSelect({
    localPlayerCellId: 0,
    myTeam: [
      { cellId: 0, championId: 1, puuid: 'p1', assignedPosition: 'top', nameVisibilityType: 'HIDDEN' },
      { cellId: 1, championId: 2, puuid: 'p2', assignedPosition: 'jungle', nameVisibilityType: 'HIDDEN' },
      { cellId: 2, championId: 3, puuid: 'p3', assignedPosition: 'middle', nameVisibilityType: 'VISIBLE' }
    ]
  })
  const profiles = { p1: mockProfile('Me#TR1', 'p1'), p2: mockProfile('Secret#TR1', 'p2'), p3: mockProfile('Friend#TR1', 'p3') }
  const html = renderToStaticMarkup(<ChampSelectPanel cs={champSelect} s={state({ champSelect, profiles, mePuuid: 'p1' })} />)
  assert.ok(!html.includes('Secret'))
  assert.ok(html.includes('Me#TR1') && html.includes('Friend#TR1'))
  const loading = parseGameSession({ gameData: { teamOne: members(1), teamTwo: members(6) } })
  assert.deepEqual(rosterPairs(state({ loading, profiles, mePuuid: 'p1' })).slice(0, 2).map((x) => x.ally?.name), ['Me#TR1', 'Champ2'])
})
test('ultimates cannot be timed, summoner spells still can', () => {
  assert.equal(parseChatCommand('mid ult'), null)
  assert.equal(parseChatCommand('top r'), null)
  assert.deepEqual(parseChatCommand('mid flash'), { lane: 'MIDDLE', spell: 'SummonerFlash' })
})
