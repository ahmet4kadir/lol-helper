import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_AFK_CONFIG, chooseBan, choosePick, laneOpponent, rankCounters, sanitizeAfkConfig, type AfkConfig, type Matchup, type PickInput } from '@shared/afk'
import { initialAppState, type AppState, type ChampBuild, type ChampSelectPlayer, type ChampSelectState, type ChampionInfo, type RuneInfo } from '@shared/types'
import { AfkPilot } from '../src/main/lcu/afkPilot'
import { applyRunes, applySpells } from '../src/main/lcu/loadout'
import { parseCountersHtml } from '../src/main/stats/lolalyticsCounters'

const AATROX = 266, SINGED = 27, GAREN = 86, TEEMO = 17, LEESIN = 64, JINX = 222
const champ = (id: number, name: string, ...roles: string[]) => ({ id, key: name, name, roles, compTags: [], tags: [] }) as unknown as ChampionInfo
const champions: Record<number, ChampionInfo> = Object.fromEntries(
  [champ(AATROX, 'Aatrox', 'top'), champ(SINGED, 'Singed', 'top'), champ(GAREN, 'Garen', 'top'), champ(TEEMO, 'Teemo', 'top'), champ(LEESIN, 'LeeSin', 'jungle'), champ(JINX, 'Jinx', 'bottom')].map((c) => [c.id, c])
)
const row = (championId: number, winRate: number, pickRate = 5) => ({ championId, lane: 'top', winRate, pickRate, banRate: 1, games: 1000, lanePct: 90 })
const meta = { patch: '16.24', fetchedAt: 0, source: 'x', byLane: { top: [row(GAREN, 53), row(TEEMO, 52), row(SINGED, 51), row(AATROX, 50)] } }
const cell = (cellId: number, championId = 0, over: Partial<ChampSelectPlayer> = {}): ChampSelectPlayer => ({
  cellId, championId, pickIntentId: 0, assignedPosition: '', summonerId: 0, puuid: '', spell1Id: 0, spell2Id: 0, isSelf: false, nameVisible: true, ...over
})
const cs = (over: Partial<ChampSelectState> = {}): ChampSelectState => ({
  localCellId: 0, timerPhase: 'BAN_PICK', timeLeftMs: 27000, myTeam: [cell(0, 0, { isSelf: true, assignedPosition: 'top', spell1Id: 14, spell2Id: 4 }), cell(1)],
  theirTeam: [cell(5), cell(6)], myBans: [], theirBans: [], myAction: null, ...over
})
const matchups: Matchup[] = [
  { championId: SINGED, winRate: 53.2, games: 1200 },
  { championId: TEEMO, winRate: 51, games: 3000 },
  { championId: GAREN, winRate: 48.9, games: 3900 }
]
const mastery = new Map([[SINGED, 80000], [GAREN, 200000], [TEEMO, 500], [LEESIN, 900000]])
const cfg = (over: Partial<AfkConfig> = {}): AfkConfig => ({ ...DEFAULT_AFK_CONFIG, mode: 'counter', ...over })
const pick = (over: Partial<PickInput> = {}) =>
  choosePick({ config: cfg(), meta, lane: 'top', opponent: champions[AATROX], matchups, mastery, free: () => true, ...over })

test('counter: Singed into Aatrox when I have Singed mastery', () => {
  assert.equal(pick()?.championId, SINGED)
  assert.match(pick()!.reason, /53\.2% into Aatrox/)
})
test('counter: banned or losing picks fall back to the list, then to the least bad', () => {
  const free = (id: number) => id !== SINGED
  assert.equal(pick({ free, config: cfg({ picks: [SINGED, TEEMO] }) })?.championId, TEEMO)
  assert.equal(pick({ free })?.championId, GAREN)
  assert.equal(pick({ opponent: null, matchups: [], config: cfg({ picks: [TEEMO] }) })?.championId, TEEMO)
})
test('a lucky small sample does not beat a solid matchup', () => {
  const lucky = [...matchups, { championId: LEESIN, winRate: 55, games: 100 }]
  assert.deepEqual(rankCounters(lucky, mastery, 0, () => true).map((m) => m.championId), [SINGED, LEESIN, TEEMO, GAREN])
  assert.deepEqual(rankCounters(lucky, mastery, 10000, () => true).map((m) => m.championId), [SINGED, LEESIN, GAREN])
})
test('list: order is kept, then most mastered champion of the lane', () => {
  const config = cfg({ mode: 'list', picks: [TEEMO, SINGED] })
  assert.equal(pick({ config })?.championId, TEEMO)
  assert.equal(pick({ config, free: (id) => id !== TEEMO })?.championId, SINGED)
  assert.equal(pick({ config, free: (id) => id !== TEEMO && id !== SINGED })?.championId, GAREN)
  assert.equal(pick({ config, free: () => false }), null)
})
test('the lane opponent is inferred, and nobody is forced into a lane they do not play', () => {
  assert.equal(laneOpponent(cs({ theirTeam: [cell(5, LEESIN), cell(6, AATROX)] }), champions, meta, 'top')?.id, AATROX)
  assert.equal(laneOpponent(cs({ theirTeam: [cell(5, LEESIN), cell(6)] }), champions, meta, 'top'), null)
  assert.equal(laneOpponent(cs(), champions, meta, ''), null)
})
test('bans follow the list but never hit a teammate hover or my own picks', () => {
  const s = cs({ myTeam: [cell(0, 0, { isSelf: true }), cell(1, 0, { pickIntentId: GAREN })] })
  assert.equal(chooseBan(cfg({ bans: [GAREN, AATROX] }), s, meta, 'top', () => true)?.championId, AATROX)
  assert.equal(chooseBan(cfg({ picks: [TEEMO] }), s, meta, 'top', () => true)?.championId, SINGED)
  assert.equal(chooseBan(cfg(), s, null, 'top', () => true), null)
})
test('config from disk is cleaned', () => {
  assert.deepEqual(sanitizeAfkConfig(undefined), DEFAULT_AFK_CONFIG)
  assert.deepEqual(sanitizeAfkConfig({ mode: 'x', picks: [1, 1, 'a', 2, 3, 4], bans: null, minMastery: -5 }), { ...DEFAULT_AFK_CONFIG, picks: [1, 2, 3] })
})
test('matchup win rates are turned around', () => {
  const html = `<script type="qwik/json">${JSON.stringify({ objs: [{ cid: 27, vsWr: 46.8, n: 1206 }, { cid: 1 }] })}</script>`
  assert.deepEqual(parseCountersHtml(html), [{ championId: 27, winRate: 53.2, games: 1206 }])
  assert.throws(() => parseCountersHtml('<html>'))
})

// ---------- the pilot against a fake client ----------
const runes = Object.fromEntries([[1, 8200], [2, 8200], [3, 8200], [4, 8200], [5, 8000], [6, 8000]].map(([id, style]) => [id, { id, style } as RuneInfo]))
const build = { runes: { primary: [1, 2, 3, 4], secondary: [5, 6], shards: [7, 7, 8] }, summoners: { ids: [4, 6] } } as unknown as ChampBuild

function rig(type: 'ban' | 'pick', config: AfkConfig, over: Partial<ChampSelectState> = {}) {
  const action = { id: 9, type, championId: 0, completed: false, isInProgress: true }
  let state: AppState = { ...initialAppState, champions, meta, runes, afk: { enabled: true, config, log: [] }, champSelect: cs({ myAction: action, ...over }) }
  const calls: string[] = []
  const log: string[] = []
  const hooks = { onHover: (_id: number) => {}, rejectLock: new Set<number>() }
  const setCs = (p: Partial<ChampSelectState>) => (state = { ...state, champSelect: { ...state.champSelect!, ...p } })
  const request = async (method: string, path: string, body?: any): Promise<any> => {
    if (path.endsWith('/session')) return { localPlayerCellId: 0, actions: state.champSelect?.myAction ? [[{ ...state.champSelect.myAction, actorCellId: 0 }]] : [] }
    if (path.includes('/actions/')) {
      if (body.completed && hooks.rejectLock.has(body.championId)) throw new Error('rejected')
      calls.push(`${body.completed ? 'lock' : 'hover'} ${body.championId}`)
      setCs({ myAction: body.completed ? null : { ...state.champSelect!.myAction!, championId: body.championId } })
      if (!body.completed) hooks.onHover(body.championId)
      return
    }
    if (path.includes('mastery')) return [...mastery].map(([championId, championPoints]) => ({ championId, championPoints }))
    if (path.endsWith('-champion-ids')) return Object.keys(champions).map(Number)
    if (method !== 'GET') calls.push(`${method} ${path.split('/v1/')[1]}`)
    if (path.endsWith('/pages')) return method === 'GET' ? [{ id: 1, name: 'Mine' }] : { id: 2, isValid: true }
    return {}
  }
  const pilot = new AfkPilot({
    lcu: { request } as any, getState: () => state, fetchCounters: async () => matchups, fetchBuild: async () => build, defaultLane: () => 'top', log: (t) => log.push(t), lockDelayMs: 5
  })
  const run = async () => {
    pilot.tick()
    await new Promise((r) => setTimeout(r, 80))
  }
  return { run, calls, log, hooks, setCs, setState: (p: Partial<AppState>) => (state = { ...state, ...p }), getState: () => state }
}

test('pilot: counter pick, lock, then spells and runes', async () => {
  const r = rig('pick', cfg(), { theirTeam: [cell(5, AATROX)] })
  await r.run()
  assert.deepEqual(r.calls, ['hover 27', 'lock 27', 'PATCH session/my-selection', 'POST pages', 'PUT currentpage'])
  assert.equal(r.log.length, 3)
})
test('pilot: a champion taken or refused at the last moment is replaced', async () => {
  const r = rig('pick', cfg({ mode: 'list', picks: [TEEMO, SINGED, GAREN] }))
  r.hooks.onHover = (id) => id === TEEMO && r.setCs({ theirBans: [TEEMO] })
  r.hooks.rejectLock.add(SINGED)
  await r.run()
  assert.deepEqual(r.calls.slice(0, 4), ['hover 17', 'hover 27', 'hover 86', 'lock 86'])
})
test('pilot: steps back when the player chooses, switches it off, or the turn is over', async () => {
  const list = cfg({ mode: 'list', picks: [TEEMO], bans: [AATROX] })
  const manual = rig('pick', list)
  manual.hooks.onHover = () => manual.setCs({ myAction: { ...manual.getState().champSelect!.myAction!, championId: GAREN } })
  await manual.run()
  assert.deepEqual(manual.calls, ['hover 17'])
  const off = rig('pick', list)
  off.hooks.onHover = () => off.setState({ afk: { ...off.getState().afk, enabled: false } })
  await off.run()
  assert.deepEqual(off.calls, ['hover 17'])
  // The ban timer ran out and the pick turn began: the ban must not be locked in as a pick.
  const late = rig('ban', list)
  late.hooks.onHover = (id) => id === AATROX && late.setCs({ myAction: { id: 10, type: 'pick', championId: 0, completed: false, isInProgress: true } })
  await late.run()
  assert.ok(!late.calls.includes(`lock ${AATROX}`))
  assert.ok(late.calls.includes(`lock ${TEEMO}`))
})
test('pilot: nothing happens when off or while only declaring intent', async () => {
  const planning = rig('pick', cfg(), { timerPhase: 'PLANNING' })
  await planning.run()
  const off = rig('pick', cfg())
  off.setState({ afk: { enabled: false, config: cfg(), log: [] } })
  await off.run()
  assert.deepEqual([planning.calls, off.calls], [[], []])
})
test('loadout: Flash keeps its key and foreign rune pages are never touched', async () => {
  const sent: any[] = []
  const lcu = (pages: any[], canAdd: boolean) => ({
    request: async (m: string, p: string, b?: any) => {
      if (m !== 'GET') sent.push([m, p.split('/v1/')[1], b])
      return p.endsWith('/pages') && m === 'GET' ? pages : p.endsWith('/inventory') ? { canAddCustomPage: canAdd } : { id: 2 }
    }
  }) as any
  await applySpells(lcu([], true), [4, 6], { spell1Id: 14, spell2Id: 4 })
  await applySpells(lcu([], true), [4, 6], { spell1Id: 4, spell2Id: 14 })
  assert.deepEqual(sent.map((x) => x[2]), [{ spell1Id: 6, spell2Id: 4 }, { spell1Id: 4, spell2Id: 6 }])
  sent.length = 0
  await assert.rejects(applyRunes(lcu([{ id: 1, name: 'Mine' }], false), build.runes, runes), /free rune page/)
  assert.equal(sent.length, 0)
  await applyRunes(lcu([{ id: 1, name: 'Mine' }, { id: 5, name: 'LoL Helper AFK' }], false), build.runes, runes)
  assert.deepEqual(sent.map((x) => x[1]), ['pages/5', 'currentpage'])
  assert.deepEqual(sent[0][2].selectedPerkIds, [1, 2, 3, 4, 5, 6, 7, 7, 8])
})
