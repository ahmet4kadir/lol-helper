import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autoAccept } from '../src/main/lcu/autoAccept'

const rig = (check: unknown, wanted: () => boolean = () => true, failures = 0) => {
  const calls: string[] = []
  const lcu = {
    request: async (method: string, path: string) => {
      if (failures-- > 0) throw new Error('busy')
      calls.push(`${method} ${path.split('/v1/')[1]}`)
      return method === 'GET' ? check : undefined
    }
  } as any
  return { calls, run: () => autoAccept({ lcu, wanted, delayMs: 0 }) }
}
const open = { state: 'InProgress', playerResponse: 'None' }

test('auto accept: accepts an unanswered match once', async () => {
  const r = rig(open)
  assert.equal(await r.run(), true)
  assert.deepEqual(r.calls, ['GET ready-check', 'POST ready-check/accept'])
})
test('auto accept: never overrides the player and stops when switched off', async () => {
  for (const playerResponse of ['Declined', 'Accepted']) {
    const r = rig({ state: 'InProgress', playerResponse })
    assert.equal(await r.run(), false)
    assert.deepEqual(r.calls, ['GET ready-check'])
  }
  const off = rig(open, () => false)
  assert.equal(await off.run(), false)
  assert.deepEqual(off.calls, [])
  let asked = 0
  const late = rig(open, () => asked++ === 0)
  assert.equal(await late.run(), false)
  assert.deepEqual(late.calls, ['GET ready-check'])
})
test('auto accept: retries a failed request, then reports it', async () => {
  assert.equal(await rig(open, undefined, 2).run(), true)
  await assert.rejects(rig(open, undefined, 9).run(), /busy/)
})
