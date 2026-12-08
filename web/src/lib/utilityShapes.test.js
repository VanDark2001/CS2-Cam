import test from 'node:test'
import assert from 'node:assert/strict'
import { attachUtilityShapes, shapeAt, shapeHasFloor, smokeContours, smokeExpansion, drawUtilityShape, smokeTint, fireCellGrowth, smoothSmokeLoop } from './utilityShapes.js'

test('fire spreads from each observed ignition and seeking never exposes future cells', () => {
  const zone = { kind: 'fire', entityId: 8, start: 0, end: 500 }
  const payload = { kind: 'fire', lifecycle: 'fire:8:1', entity_id: 8, state: 'known' }
  const events = [
    { tick: 0, cells: [[0, 0, -400]] },
    { tick: 64, cells: [[0, 0, -400], [40, 0, -600]] },
    { tick: 128, cells: [[40, 0, -600]] },
    { tick: 192, cells: [[0, 0, -400], [40, 0, -600]] },
    { tick: 256, cells: [] },
  ].map(frame => ({ type: 'utility_shape', tick: frame.tick, payload: { ...payload, cells: frame.cells } }))
  attachUtilityShapes([zone], events, 64)
  assert.equal(shapeAt(zone, 63).cells.length, 1)
  const spreading = shapeAt(zone, 64)
  assert.equal(fireCellGrowth(spreading, 0, 64), 1)
  assert.equal(fireCellGrowth(spreading, 1, 64), 0)
  assert(fireCellGrowth(spreading, 1, 84) > 0 && fireCellGrowth(spreading, 1, 84) < 1)
  assert.equal(fireCellGrowth(spreading, 1, 108), 1)
  assert.deepEqual(shapeAt(zone, 192).cellStarts, [192, 64])
  assert.equal(shapeAt(zone, 64), spreading)
  assert.equal(zone.end, 256)
  assert.equal(shapeHasFloor(spreading, 'lower'), true)
})

test('smoke smoothing suppresses voxel stair teeth without joining separate loops', () => {
  const loops = smokeContours([[0, 0, 8], [1, 0, 9], [2, 0, 8], [3, 0, 9], [4, 0, 8], [5, 0, 9], [6, 0, 8], [0, 20, 21]])
  const smoothed = loops.map(smoothSmokeLoop)
  assert.equal(smoothed.length, 2)
  const roughness = points => points.reduce((total, point, i) => {
    const previous = points[(i + points.length - 1) % points.length], next = points[(i + 1) % points.length]
    return total + Math.hypot(previous[0] + next[0] - 2 * point[0], previous[1] + next[1] - 2 * point[1])
  }, 0)
  assert(roughness(smoothed[0]) < roughness(loops[0]) * .5)
  assert(smoothed[0].every(([x]) => x < 10))
  assert(smoothed[1].every(([x]) => x >= 20))
})

test('smoke uses distinct pale team tints and a neutral unknown fallback', () => {
  const ct = smokeTint('#4aa3ff'), t = smokeTint('#f3bf4c')
  const rgb = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))
  assert(rgb(ct)[2] > rgb(ct)[0])
  assert(rgb(t)[0] > rgb(t)[2])
  assert(rgb(ct).every(channel => channel >= 170))
  assert(rgb(t).every(channel => channel >= 170))
  assert.equal(smokeTint(null), '#e3e8e5')
})

test('smoke boundary retains a courtyard hole and diagonal disconnected islands', () => {
  const loops = smokeContours([[0, 0, 3], [1, 0, 1], [1, 2, 3], [2, 0, 3], [3, 3, 4]])
  assert.equal(loops.length, 3)
  const areas = loops.map(loop => loop.reduce((area, [x, y], i) => {
    const next = loop[(i + 1) % loop.length]
    return area + x * next[1] - next[0] * y
  }, 0) / 2).sort((a, b) => a - b)
  assert.deepEqual(areas, [-1, 1, 9])
})

test('smoke takes 2.4 replay seconds to unfold and seeking is deterministic', () => {
  assert.equal(smokeExpansion(0), 0)
  assert.equal(smokeExpansion(1.2), .5)
  assert(smokeExpansion(1.25) < .6)
  assert.equal(smokeExpansion(2.4), 1)
  assert.equal(smokeExpansion(100), 1)
  assert.equal(smokeExpansion(-1), 0)
  const record = elapsed => {
    const calls = []
    const ctx = new Proxy({ globalAlpha: .8, getTransform: () => ({ a: 2, b: 0 }), createRadialGradient: (...args) => { calls.push(['gradient', ...args]); return { addColorStop() {} } } }, {
      get: (target, key) => target[key] ?? ((...args) => calls.push([key, ...args])),
      set: (target, key, value) => { target[key] = value; calls.push([key, typeof value === 'object' ? 'gradient' : value]); return true },
    })
    drawUtilityShape(ctx, { state: 'known', kind: 'smoke', origin: [0, 0], x: 20, y: 20, step: 20, layers: { all: [[0, 0, 3], [1, 0, 3]] } }, null, (x, y) => ({ x, y }), '#fff', elapsed)
    return calls
  }
  const early = record(.5), late = record(1.5)
  assert(early.find(call => call[0] === 'gradient')[6] < late.find(call => call[0] === 'gradient')[6])
  assert.deepEqual(record(.5), early)
  assert(early.some(call => call[0] === 'quadraticCurveTo'))
  assert(early.some(call => call[0] === 'filter' && call[1] === 'blur(24px)'))
  assert(early.some(call => call[0] === 'fill' && call[1] === 'evenodd'))
})

test('shapes use only previous observations and preserve observed extinction', () => {
  const zone = { kind: 'fire', entityId: 20, start: 100, end: 600 }
  attachUtilityShapes([zone], [
    { type: 'utility_shape', tick: 110, payload: { kind: 'fire', lifecycle: 'fire:20:1', entity_id: 20, state: 'known', cells: [[1, 2, -600], [2, 3, -400]] } },
    { type: 'utility_shape', tick: 140, payload: { kind: 'fire', lifecycle: 'fire:20:1', entity_id: 20, state: 'known', cells: [] } },
    { type: 'utility_shape_end', tick: 150, payload: { kind: 'fire', lifecycle: 'fire:20:1' } },
  ], 64)
  assert.equal(shapeAt(zone, 109), null)
  assert.equal(shapeAt(zone, 139).tick, 110)
  assert.equal(shapeHasFloor(shapeAt(zone, 139), 'lower'), true)
  assert.equal(shapeHasFloor(shapeAt(zone, 139), 'upper'), true)
  assert.equal(shapeHasFloor(shapeAt(zone, 140), 'lower'), false)
  assert.equal(zone.end, 140)
  assert.equal(shapeAt(zone, 115).cells.length, 2)
})

test('observed expiry overrides an old approximate smoke duration', () => {
  const zone = { kind: 'smoke', entityId: 3, start: 0, end: 18 * 64, stop: 22 * 64 }
  const payload = { kind: 'smoke', lifecycle: 'smoke:3:1', entity_id: 3, state: 'known', layers: { all: [[0, 0, 1]], upper: [[0, 0, 1]], lower: [] } }
  attachUtilityShapes([zone], [{ type: 'utility_shape', tick: 1, payload }, { type: 'utility_shape_end', tick: 22 * 64, payload }], 64)
  assert.equal(zone.end, 22 * 64)
  assert.equal(zone.duration, 22 * 64)
})

test('reused entity index does not merge separate serials or read a future floor', () => {
  const a = { kind: 'smoke', entityId: 2, start: 0, end: 100 }, b = { kind: 'smoke', entityId: 2, start: 200, end: 300 }
  const frame = (tick, serial, floor) => ({ type: 'utility_shape', tick, payload: { kind: 'smoke', lifecycle: `smoke:2:${serial}`, entity_id: 2, state: 'known', layers: { all: [[0, 0, 1]], upper: floor === 'upper' ? [[0, 0, 1]] : [], lower: floor === 'lower' ? [[0, 0, 1]] : [] } } })
  attachUtilityShapes([a, b], [frame(10, 1, 'upper'), frame(210, 2, 'lower')], 64)
  assert.equal(a.shapes.length, 1); assert.equal(b.shapes.length, 1)
  assert.equal(shapeHasFloor(shapeAt(a, 15), 'lower'), false)
  assert.equal(shapeHasFloor(shapeAt(b, 215), 'lower'), true)
})
