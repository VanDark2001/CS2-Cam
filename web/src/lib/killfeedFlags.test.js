import test from 'node:test'
import assert from 'node:assert/strict'
import { killfeedFlags, isHeadshot } from './killfeedFlags.js'

test('native Source 2 death flags expose each recorded kill condition', () => {
  const data = { thrusmoke: true, penetrated: 2, attackerinair: true, attackerblind: true, noscope: true, assistedflash: true }
  assert.deepEqual(killfeedFlags(data).map(flag => flag.kind), ['smoke', 'wall', 'air', 'blind', 'noscope', 'flash'])
  assert.equal(killfeedFlags({ penetrated: 0, attackerblind: false, headshot: true }).length, 0)
  assert.equal(isHeadshot({ headshot: 'false' }), false)
})

test('legacy flags work without inventing conditions from missing data or false strings', () => {
  assert.deepEqual(killfeedFlags({ through_smoke: 'true', penetrated_objects: 1, attacker_in_air: 1, attacker_blind: '1' }).map(flag => flag.kind), ['smoke', 'wall', 'air', 'blind'])
  assert.deepEqual(killfeedFlags({ thrusmoke: 'false', noscope: '0', victim_blind: true }), [])
  assert.deepEqual(killfeedFlags({}), [])
})
