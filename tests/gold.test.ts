import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ItemInfo } from '@shared/types'
import { fmtGold, itemGold, teamGoldDiff } from '../src/renderer/overlay/lanes'
import { addSample, trendOf, type GoldSample } from '../src/renderer/overlay/useGoldTrend'
import { player, snapshot } from './helpers'

const items = { 1: { id: 1, gold: 3000 } as ItemInfo }
const item = (itemID: number, price: number, count = 1) => ({ itemID, price, count, displayName: '', slot: 0 })

test('item value uses the full price and falls back to the live price', () => {
  const me = player('Me#TR1', 'ORDER', 'JUNGLE', { items: [item(1, 700), item(2, 50, 3)] })
  assert.equal(itemGold(me, items), 3150)
  const live = snapshot(100, { players: [me, player('Foe#TR1', 'CHAOS', 'JUNGLE', { items: [item(2, 150)] })] })
  assert.equal(teamGoldDiff(live, items), 3000)
})
test('gold format', () => assert.deepEqual([0, 450, -450, 1250, -2000].map(fmtGold), ['0', '+450', '-450', '+1.3k', '-2.0k']))
test('trend covers three minutes and resets on a new game', () => {
  let s: GoldSample[] = []
  for (let t = 0; t <= 179; t++) s = addSample(s, { t, diff: t * 10 })
  assert.equal(trendOf(s), null)
  for (let t = 180; t <= 400; t++) s = addSample(s, { t, diff: t * 10 })
  assert.equal(trendOf(s), 1800)
  assert.equal(s.length, 181)
  s = addSample(s, { t: 3, diff: 0 })
  assert.equal(trendOf(s), null)
})
