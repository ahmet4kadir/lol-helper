import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CAMPS } from '@shared/gameConstants'
import { campStatus, firstClear, inFirstClear, nextCamps, objectiveCall } from '@shared/jungle'
import { objectiveRows } from '@shared/objectives'
import type { ChampionInfo } from '@shared/types'
import { snapshot } from './helpers'

const champ = (...compTags: string[]) => ({ name: 'X', compTags }) as ChampionInfo
const camp = (id: string) => CAMPS.find((c) => c.id === id)!
const ids = (r: ReturnType<typeof firstClear>) => r.camps.map((c) => c.id)

test('camp states', () => {
  assert.deepEqual(campStatus(camp('blue-blue'), {}, 50, 'CLASSIC'), { state: 'pending', left: 5 })
  assert.equal(campStatus(camp('blue-blue'), {}, 60, 'CLASSIC').state, 'unknown')
  assert.deepEqual(campStatus(camp('blue-blue'), { 'blue-blue': 60 }, 100, 'CLASSIC'), { state: 'dead', left: 260 })
  assert.equal(campStatus(camp('blue-blue'), { 'blue-blue': 60 }, 331, 'SWIFTPLAY').state, 'up')
})
test('scuttle respawn starts after both are dead', () => {
  const top = camp('scuttle-top')
  assert.equal(campStatus(top, { 'scuttle-top': 180 }, 400, 'CLASSIC').state, 'waiting')
  assert.deepEqual(campStatus(top, { 'scuttle-top': 180, 'scuttle-bot': 200 }, 210, 'CLASSIC'), { state: 'dead', left: 140 })
})
test('first clear ends on the side with the better gank', () => {
  const top = { TOP: { ally: champ('cc', 'engage') } }
  const bot = { UTILITY: { ally: champ('cc', 'engage') } }
  assert.deepEqual(ids(firstClear('ORDER', bot)), ['blue-blue', 'blue-gromp', 'blue-wolves', 'blue-raptors', 'blue-red', 'blue-krugs', 'scuttle-bot'])
  assert.deepEqual(ids(firstClear('ORDER', top)).slice(0, 2), ['blue-red', 'blue-krugs'])
  assert.deepEqual(ids(firstClear('CHAOS', top)).slice(-3), ['red-red', 'red-krugs', 'scuttle-top'])
  assert.equal(ids(firstClear('CHAOS', bot))[0], 'red-red')
  assert.equal(firstClear('ORDER', {}).finish, 'bottom')
})
test('after the first clear the next camps follow respawns', () => {
  const r = firstClear('ORDER', {})
  const kills = Object.fromEntries(r.camps.slice(0, 6).map((c, i) => [c.id, 60 + i * 20]))
  assert.equal(inFirstClear(r, {}, 60), true)
  assert.equal(inFirstClear(r, kills, 170), false)
  assert.equal(inFirstClear(r, {}, 240), false)
  assert.deepEqual(nextCamps(r, kills, 170, 'CLASSIC').map((x) => x.camp.id), ['blue-gromp', 'blue-wolves', 'blue-raptors'])
})
test('objective call prefers what spawns soon', () => {
  assert.equal(objectiveCall(objectiveRows(snapshot(100))), null)
  assert.deepEqual(objectiveCall(objectiveRows(snapshot(250))), { label: 'Dragon', left: 50, side: 'bottom' })
  assert.equal(objectiveCall(objectiveRows(snapshot(850)))?.side, 'top')
})
