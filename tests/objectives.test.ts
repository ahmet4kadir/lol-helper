import assert from 'node:assert/strict'
import { test } from 'node:test'
import { objectiveRows } from '@shared/objectives'
import { CAMPS, campRespawn } from '@shared/gameConstants'
import { travelTime } from '../src/renderer/overlay/widgets/BaseTimer'
import { player, snapshot } from './helpers'

const ids = (t: number, over = {}) => objectiveRows(snapshot(t, over)).map((r) => r.id)
const row = (id: string, t: number, over = {}) => objectiveRows(snapshot(t, over)).find((r) => r.id === id)
const drake = (time: number, KillerName: string, DragonType = 'Earth') => ({ id: time, name: 'DragonKill', time, KillerName, DragonType })

test('first spawns match season 2026', () => {
  assert.deepEqual(objectiveRows(snapshot(0)).map((r) => [r.id, r.left]), [['dragon', 300], ['grubs', 480], ['herald', 900], ['baron', 1200]])
  const at = Object.fromEntries(CAMPS.map((c) => [c.id, c.firstSpawn]))
  assert.deepEqual([at['blue-blue'], at['red-wolves'], at['blue-gromp'], at['red-krugs'], at['scuttle-top']], [55, 55, 67, 67, 175])
})
test('grubs end after three kills, or a quiet minute, or at 14:45', () => {
  const g = (n: number) => ({ events: Array.from({ length: n }, (_, i) => ({ id: i, name: 'HordeKill', time: 500 + i })) })
  assert.equal(row('grubs', 510, g(2))?.leavesIn, 375)
  assert.equal(row('grubs', 510, g(3)), undefined)
  assert.equal(row('grubs', 600, g(1)), undefined)
  assert.ok(!ids(885).includes('grubs'))
})
test('dragon respawns in 5:00, Elder 6:00 after a fourth drake', () => {
  const four = [400, 750, 1100, 1450].map((x) => drake(x, 'Me'))
  assert.equal(row('dragon', 500, { events: four.slice(0, 1) })?.left, 200)
  const e = row('dragon', 1460, { events: four })
  assert.deepEqual([e?.label, e?.left], ['Elder Dragon', 350])
  // Two each is not a soul.
  const split = four.map((d, i) => ({ ...d, KillerName: i % 2 ? 'Foe#TR1' : 'Me' }))
  assert.equal(row('dragon', 1460, { events: split })?.label, 'Dragon')
  assert.equal(row('dragon', 1900, { events: [...four, drake(1850, 'Foe', 'Elder')] })?.left, 310)
})
test('herald leaves at 19:45 and Baron respawns in 6:00', () => {
  assert.equal(row('herald', 1000)?.leavesIn, 185)
  assert.ok(!ids(1185).includes('herald'))
  assert.equal(row('baron', 1310, { events: [{ id: 1, name: 'BaronKill', time: 1300 }] })?.left, 350)
})
test('Swiftplay has its own objectives and camp timers; other maps have none', () => {
  assert.deepEqual(ids(0, { gameMode: 'SWIFTPLAY' }), ['baron', 'elder'])
  assert.deepEqual(ids(0, { gameMode: 'ARAM', mapNumber: 12 }), [])
  assert.deepEqual(CAMPS.slice(0, 3).map((c) => campRespawn(c, 'SWIFTPLAY')), [270, 270, 120])
  assert.equal(campRespawn(CAMPS[0], 'CLASSIC'), 300)
})
test('homeguard makes the walk shorter after 14:00', () => {
  const p = player('Foe#TR1', 'CHAOS', 'TOP')
  const early = travelTime(p, 'TOP', undefined, {}, 0, 300).travel
  const late = travelTime(p, 'TOP', undefined, {}, 0, 900).travel
  assert.ok(late < early && early < 10000 / 340, `${early} ${late}`)
})
