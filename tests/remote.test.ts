import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initialAppState, type AppState, type ChampionInfo } from '@shared/types'
import { parseChampSelect } from '../src/main/lcu/champSelect'
import { RemoteCommands } from '../src/main/remote/commands'
import { RemoteServer, lanAddress } from '../src/main/remote/server'

const champions = Object.fromEntries([[27, 'Singed'], [266, 'Aatrox'], [86, 'Garen']].map(([id, name]) => [id, { id, key: name, name, roles: ['top'], compTags: [] } as unknown as ChampionInfo]))
const session = () => ({
  localPlayerCellId: 0,
  timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 25000 },
  myTeam: [
    { cellId: 0, championId: 0, assignedPosition: 'top', summonerId: 11, puuid: 'me' },
    { cellId: 1, championId: 86, assignedPosition: 'jungle', summonerId: 0, puuid: '', obfuscatedSummonerId: 77, nameVisibilityType: 'HIDDEN' }
  ],
  theirTeam: [{ cellId: 5, championId: 0 }],
  bans: { myTeamBans: [266], theirTeamBans: [] },
  actions: [[{ id: 9, actorCellId: 0, championId: 0, completed: false, isInProgress: true, type: 'pick' }]],
  positionSwaps: [{ id: 3, cellId: 1, state: 'RECEIVED' }],
  pickOrderSwaps: [{ id: 4, cellId: 1, state: 'AVAILABLE' }],
  trades: [{ id: 5, cellId: 1, state: 'INVALID' }]
})

function rig(over: Partial<AppState> = {}) {
  const state: AppState = { ...initialAppState, lcuConnected: true, phase: 'ChampSelect', champions, champSelect: parseChampSelect(session()), ...over }
  const sent: [string, any][] = []
  let manual = 0
  const request = async (method: string, path: string, body?: any): Promise<any> => {
    if (method !== 'GET') return void sent.push([path.split('/v1/')[1], body])
    if (path.endsWith('/session')) return session()
    if (path.endsWith('/conversations')) return [{ id: 'a b', type: 'championSelect' }]
    if (path.endsWith('/messages'))
      return [
        { id: '1', type: 'system', body: 'joined_room' },
        { id: '2', type: 'groupchat', body: '<img src=x onerror=alert(1)>', fromObfuscatedSummonerId: 77 },
        { id: '3', type: 'groupchat', body: 'hi', fromSummonerId: 11 }
      ]
    if (path.endsWith('pickable-champion-ids')) return [27, 266, 86]
    if (path.endsWith('/ready-check')) return { state: 'InProgress', playerResponse: 'None' }
  }
  const commands = new RemoteCommands({ lcu: { request } as any, getState: () => state, applyLoadout: async () => ['Runes set'], onManualAction: () => manual++ })
  return { commands, sent, manual: () => manual }
}

test('view: what can be picked, open swaps, and chat by lane instead of name', async () => {
  const cs = (await rig().commands.view()).champSelect!
  assert.deepEqual(cs.available, [27])
  assert.deepEqual([cs.action?.id, cs.secondsLeft, cs.lane, cs.canSetLoadout], [9, 25, 'Top', false])
  assert.deepEqual(cs.allies[1].swaps.map((w) => [w.kind, w.state]), [['pick-order', 'AVAILABLE'], ['position', 'RECEIVED']])
  assert.deepEqual(cs.chat.map((m) => [m.from, m.self]), [['Jungle', false], ['You', true]])
})
test('view: ready check only while there is one', async () => {
  assert.deepEqual((await rig({ phase: 'ReadyCheck', champSelect: null }).commands.view()).readyCheck, { response: 'None' })
  assert.equal((await rig().commands.view()).readyCheck, null)
})
test('commands reach the right endpoint', async () => {
  const r = rig()
  await r.commands.run({ type: 'champion', championId: 27, actionId: 9, lock: true })
  await r.commands.run({ type: 'swap', kind: 'position', id: 3, op: 'accept' })
  await r.commands.run({ type: 'swap', kind: 'pick-order', id: 4, op: 'request' })
  await r.commands.run({ type: 'chat', text: '  gl hf ' })
  assert.deepEqual(r.sent, [
    ['session/actions/9', { championId: 27, completed: true }],
    ['session/position-swaps/3/accept', undefined],
    ['session/pick-order-swaps/4/request', undefined],
    ['conversations/a%20b/messages', { body: 'gl hf', type: 'chat' }]
  ])
  assert.equal(r.manual(), 1)
})
test('commands that do not fit the moment are refused', async () => {
  const r = rig()
  const bad = [
    null, {}, { type: 'champion', championId: 27, actionId: 8, lock: true }, { type: 'champion', championId: 999, actionId: 9 }, { type: 'champion', championId: 27 },
    { type: 'swap', kind: 'position', id: 3, op: '../../x' }, { type: 'swap', kind: 'pick-order', id: 4, op: 'accept' }, { type: 'swap', kind: 'x', id: 3, op: 'accept' },
    { type: 'ready', accept: true }, { type: 'chat', text: ' ' }, { type: 'loadout' }
  ]
  for (const b of bad) await assert.rejects(r.commands.run(b), undefined, JSON.stringify(b))
  assert.deepEqual(r.sent, [])
})
test('server: needs the key, hands out a new one each time, and stops', async () => {
  const r = rig()
  const server = new RemoteServer(r.commands, () => champions)
  const first = await server.start('127.0.0.1', 0)
  const url = new URL(await server.start('127.0.0.1', 0))
  const key = url.hash.slice(1)
  assert.notEqual(key, new URL(first).hash.slice(1))
  const get = (path: string, headers: Record<string, string> = {}, body?: string) => fetch(url.origin + path, { headers, body, method: body ? 'POST' : 'GET' })
  const page = await (await get('/')).text()
  assert.ok(!page.includes(key) && !page.includes('__NONCE__'))
  assert.equal((await get('/api/state')).status, 403)
  assert.equal((await get('/api/do', { 'x-key': 'wrong' }, '{"type":"chat","text":"x"}')).status, 403)
  assert.equal((await get('/api/champions', { 'x-key': key })).status, 200)
  assert.equal((await (await get('/api/state', { 'x-key': key })).json()).phase, 'ChampSelect')
  assert.deepEqual(await (await get('/api/do', { 'x-key': key }, '{"type":"chat","text":"x"}')).json(), { ok: true, message: 'Sent' })
  assert.equal((await get('/api/do', { 'x-key': key }, '{nope')).status, 400)
  assert.equal((await get('/api/do', { 'x-key': key }, `"${'x'.repeat(5000)}"`)).status, 400)
  assert.equal(r.sent.length, 1)
  await server.stop()
  await assert.rejects(get('/'))
})
test('the home network address wins over VPN and virtual adapters', () => {
  const v4 = (address: string, internal = false) => [{ address, family: 'IPv4', internal }] as any
  assert.equal(lanAddress({ 'vEthernet (WSLCore)': v4('172.19.208.1'), NordLynx: v4('10.5.0.2'), Tailscale: v4('169.254.83.107'), Ethernet: v4('192.168.1.114'), lo: v4('127.0.0.1', true) }), '192.168.1.114')
  assert.equal(lanAddress({ 'Wi-Fi': v4('10.0.0.7') }), '10.0.0.7')
  assert.equal(lanAddress({ Ethernet: v4('8.8.8.8') }), null)
})
