import test from 'node:test'
import assert from 'node:assert/strict'
import { smokeDisruptions, c4BlastState, blastOnFloor, C4_BLAST_SECONDS, drawDisruptedSmoke } from './blastEffects.js'
import { prepareReplayEffects } from './replayEffects.js'

const smoke = { kind: 'smoke', x: 0, y: 0, z: -400, start: 0, end: 2000 }
const blast = { kind: 'he', x: 0, y: 0, z: -400, start: 640 }

test('HE opens existing smoke quickly and refills it smoothly without mutating samples', () => {
  const shape = { state: 'known', origin: [-160, -160], step: 20, layers: { all: [[6, 4, 12]] } }
  const before = JSON.stringify([smoke, shape, blast])
  const at = seconds => smokeDisruptions(smoke, [blast], 640 + seconds * 64, 64, null, shape)
  assert.deepEqual(at(-.01), []); assert.deepEqual(at(0), [])
  assert(at(.05)[0].radius < at(.2)[0].radius)
  assert.equal(at(.5)[0].opacity, 1)
  assert(at(1.6)[0].opacity < at(.8)[0].opacity)
  assert(at(2.7)[0].radius < at(1)[0].radius)
  assert.deepEqual(at(2.8), [])
  assert.deepEqual(at(.5), at(.5))
  assert.equal(JSON.stringify([smoke, shape, blast]), before)
})

test('reused entities, future smoke, expired clouds, distant blasts and other floors never inherit a cut', () => {
  for (const zone of [{ ...smoke, start: 650 }, { ...smoke, end: 640 }, { ...smoke, x: 1000 }]) assert.deepEqual(smokeDisruptions(zone, [blast], 660), [])
  assert.deepEqual(smokeDisruptions(smoke, [{ ...blast, z: -700 }], 660, 64, 'upper'), [])
  assert.deepEqual(smokeDisruptions(smoke, [{ ...blast, z: null }], 660, 64, 'upper'), [])
  assert.equal(blastOnFloor({ z: -700 }, 'lower'), true)
  assert.equal(blastOnFloor({ z: -495 }, 'upper'), true)
  assert.deepEqual(smokeDisruptions(smoke, [blast], 660, 64, 'upper', { state: 'known', layers: { upper: [] } }), [])
  const crossFloor={state:'known',origin:[-160,-160],step:20,layers:{upper:[[8,6,10]],lower:[[8,6,10]]}}
  assert.equal(smokeDisruptions(smoke,[blast],660,64,'upper',crossFloor).length,1)
  assert.equal(smokeDisruptions(smoke,[blast],660,64,'lower',crossFloor).length,0)
  const fast=smokeDisruptions(smoke, [blast], 660, 128)[0], normal=smokeDisruptions(smoke, [{ ...blast, start: 650 }], 660, 64)[0]
  assert.equal(fast.age,normal.age); assert.equal(fast.radius,normal.radius); assert.equal(fast.opacity,normal.opacity)
})

test('C4 uses only the observed explosion and fixed plant position, not the moving bomber', () => {
  const plant = { type: 'bomb_planted', tick: 100, data: { x: 10, y: 20, z: -700 } }
  const boom = { type: 'bomb_exploded', tick: 2700, data: { user_X: 999, user_Y: 888 } }
  assert.equal(prepareReplayEffects([plant]).blasts.length, 0)
  assert.equal(prepareReplayEffects([plant, { type: 'bomb_defused', tick: 1000, data: {} }]).blasts.length, 0)
  const effects = prepareReplayEffects([plant, boom, boom])
  assert.deepEqual(effects.blasts, [{ kind: 'c4', start: 2700, x: 10, y: 20, z: -700 }])
  assert.equal(c4BlastState(effects.blasts[0], 2699), null)
  assert.equal(prepareReplayEffects([boom]).blasts.length, 0)
  assert.equal(prepareReplayEffects([{ ...boom, data: { x: 0, y: 0, z: 0 } }]).blasts.length, 1)
  assert.equal(prepareReplayEffects([{ ...boom, data: { x: null, y: null } }]).blasts.length, 0)
  assert.deepEqual(prepareReplayEffects([]).blasts, [])
})

test('C4 circular shockwave expands and fades deterministically when paused or rewound', () => {
  const c4 = { ...blast, kind: 'c4' }
  const early = c4BlastState(c4, 650), late = c4BlastState(c4, 700)
  assert.equal(early.billows, undefined)
  assert(late.radius > early.radius)
  assert(late.opacity < c4BlastState(c4, 680).opacity)
  assert.deepEqual(c4BlastState(c4, 650), early)
  assert.equal(c4BlastState(c4, 640 + C4_BLAST_SECONDS * 64), null)
  assert.equal(c4BlastState({ ...c4, x: null }, 650), null)
})

test('smoke holes erase only an isolated layer, preserving the map composite and device transform', () => {
  const events = []
  const context = label => new Proxy({ globalAlpha: .5, globalCompositeOperation: 'source-over', getTransform: () => ({ a: 2, b: 0, c: 0, d: 2, e: 3, f: 4 }), createRadialGradient: () => ({ addColorStop() {} }) }, {
    get: (target, key) => target[key] ?? ((...args) => events.push([label, key, ...args])),
    set: (target, key, value) => { events.push([label, key, value]); target[key] = value; return true },
  })
  const parent = context('map'), layer = context('smoke')
  parent.canvas = { width: 200, height: 120 }
  const previous = globalThis.OffscreenCanvas
  globalThis.OffscreenCanvas = class { getContext() { return layer } }
  try {
    drawDisruptedSmoke(parent, target => target.fillRect(0, 0, 50, 50), [{ x: 20, y: 20, radius: 10, opacity: 1, age: .4, seed: 1 }], (x, y) => ({ x, y }))
  } finally { if (previous === undefined) delete globalThis.OffscreenCanvas; else globalThis.OffscreenCanvas = previous }
  assert(events.some(event => event[0] === 'smoke' && event[1] === 'globalCompositeOperation' && event[2] === 'destination-out'))
  assert(!events.some(event => event[0] === 'map' && event[1] === 'globalCompositeOperation' && event[2] === 'destination-out'))
  assert(events.some(event => event[0] === 'smoke' && event[1] === 'setTransform' && event[2] === 2 && event[6] === 3))
  assert.equal(parent.globalAlpha, .5)
  assert.equal(events.filter(event => event[0] === 'map' && event[1] === 'drawImage').length, 1)
})
