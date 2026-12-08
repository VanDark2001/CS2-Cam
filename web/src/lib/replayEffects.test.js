import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareReplayEffects, trajectoryAt, activeEffectZone, effectRemainingSeconds, formatEffectRemaining , blindAmount, drawEffectIcons, drawDetonation, drawEffectAreas } from './replayEffects.js'

test('HE uses its own network radius at the exact detonation, with safe legacy fallback', () => {
  const detonation = (tick, id = 7) => ({ type: 'hegrenade_detonate', tick, data: { entityid: id, x: '500', y: '500' } })
  const params = (patch = {}, tick = 100) => ({ type: 'grenade_blast_params', tick, data: { kind: 'he', entity_id: 7, damage_radius: 500, sample_tick: tick - 1, radius_source: 'network:m_DmgRadius', ...patch } })
  const effects = prepareReplayEffects([detonation(100), params(), detonation(200), detonation(100, 8)])
  assert.deepEqual(effects.zones.map(zone => zone.damageRadius), [500, undefined, undefined])
  for (const patch of [{ damage_radius: -1 }, { damage_radius: Infinity }, { radius_source: 'visual' }, { sample_tick: 101 }, { sample_tick: 91 }, { sample_tick: null }]) {
    assert.equal(prepareReplayEffects([detonation(100), params(patch)]).zones[0].damageRadius, undefined)
  }
  const render = radius => {
    const arcs = []
    const ctx = new Proxy({ globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) }, { get: (target, key) => target[key] ?? (key === 'arc' ? (...args) => arcs.push(args) : () => {}), set: (target, key, value) => (target[key] = value, true) })
    const zone = { ...effects.zones[0], damageRadius: radius }
    drawEffectAreas(ctx, { zones: [zone] }, 116, { x: 0, y: 1000, scale: 1 }, 1024, 1024)
    return arcs[0][2]
  }
  assert(Math.abs(render(500) / render(undefined) - 500 / 350) < 1e-9)
})

test('smoke and fire have no countdown labels or rings while C4 keeps its timer', () => {
  const labels = [], arcs = []
  const ctx = new Proxy({}, { get: (_, key) => key === 'fillText' ? text => labels.push(text) : key === 'arc' ? (...args) => arcs.push(args) : () => {}, set: () => true })
  const meta = { x: 0, y: 1000, scale: 1 }
  const make = kind => ({ kind, x: 500, y: 500, start: 0, end: 2560, duration: 2560 })
  drawEffectIcons(ctx, { zones: [make('smoke'), make('fire'), make('he'), make('flash')] }, 0, meta, 800, 800)
  assert.deepEqual(labels, []); assert.deepEqual(arcs, [])
  drawEffectIcons(ctx, { zones: [make('bomb')] }, 0, meta, 800, 800)
  assert.deepEqual(labels, ['40']); assert(arcs.length > 0)
})

test('HE shockwaves expand and fade, while flash detonations are white without rings', () => {
  const render = (kind, elapsed) => {
    const calls = [], stops = []
    const ctx = new Proxy({ globalAlpha: 1, createRadialGradient: () => ({ addColorStop: (...args) => stops.push(args) }) }, {
      get: (target, key) => target[key] ?? ((...args) => calls.push([key, ...args])),
      set: (target, key, value) => { target[key] = value; calls.push([key, typeof value === 'object' ? 'gradient' : value]); return true },
    })
    drawDetonation(ctx, kind, { x: 10, y: 20 }, 40, elapsed)
    return { calls, stops }
  }
  const early = render('he', .1), late = render('he', .3)
  assert(early.calls.find(call => call[0] === 'arc')[3] < late.calls.find(call => call[0] === 'arc')[3])
  assert(early.calls.find(call => call[0] === 'globalAlpha')[1] > late.calls.find(call => call[0] === 'globalAlpha')[1])
  const flash = render('flash', .1)
  assert(flash.stops.every(([, color]) => color.startsWith('#ffffff')))
  assert(!flash.calls.some(call => call[0] === 'stroke'))
  assert.deepEqual(render('he', .1), early)
  assert.deepEqual(render('he', .5).calls, [])
  assert.deepEqual(render('flash', .4).calls, [])
})

const pathEvent = (entity = 7, start = 100) => ({ type: 'grenade_trajectory', tick: start, data: {
  entity_id: entity, grenade_type: 'CSmokeGrenadeProjectile',
  points: [[start, 0, 0], [start + 4, 4, 0], [start + 8, 4, 4], [start + 20, 4, 4]],
} })

test('C4 waits for observed explosion instead of dropping into the ordinary clock after nominal fuse', () => {
  const effects=prepareReplayEffects([{type:'bomb_planted',tick:0,data:{x:1,y:2}},{type:'bomb_exploded',tick:2624,data:{}}],64)
  const bomb=activeEffectZone(effects,2600,'bomb')
  assert(bomb);assert.equal(effectRemainingSeconds(bomb,2600,64),0)
  assert.equal(activeEffectZone(effects,2624,'bomb'),null)
})

test('a bounce follows the recorded corner and never exposes future points', () => {
  const path = prepareReplayEffects([pathEvent()]).paths[0]
  const frame = trajectoryAt(path, 106)
  assert.deepEqual(frame.head, [106, 4, 2])
  assert(frame.tail.every(point => point[0] <= 106))
  assert.equal(trajectoryAt(path, 99), null)
  // Pause/seek to the same tick yields the identical visual state.
  assert.deepEqual(trajectoryAt(path, 106), frame)
})

test('detonation ends flight; an expiry with no coordinates ends the cloud', () => {
  const effects = prepareReplayEffects([
    pathEvent(), { type: 'smokegrenade_detonate', tick: 109, data: { entityid: 7, x: 4, y: 4 } },
    { type: 'smokegrenade_expired', tick: 150, data: { entityid: 7 } },
  ])
  assert.equal(effects.paths[0].end, 109)
  assert.equal(effects.zones[0].end, 150)
  assert.equal(trajectoryAt(effects.paths[0], 109).flying, false)
  assert.equal(trajectoryAt(effects.paths[0], 142), null)
})

test('a reused entity is paired with its own later detonation', () => {
  const effects = prepareReplayEffects([
    pathEvent(), { type: 'smokegrenade_detonate', tick: 109, data: { entityid: 7, x: 4, y: 4 } },
    pathEvent(7, 200), { type: 'smokegrenade_detonate', tick: 216, data: { entityid: 7, x: 4, y: 4 } },
  ])
  assert.deepEqual(effects.paths.map(path => path.end), [109, 216])
})

test('missing coordinates stay unknown and knife/grenade events produce no gunfire', () => {
  const effects = prepareReplayEffects([
    { type: 'smokegrenade_detonate', tick: 20, data: { x: null, y: null } },
    ...['weapon_ak47', 'weapon_knife_skeleton', 'weapon_molotov', 'weapon_flashbang'].map(weapon => ({ type: 'weapon_fire', tick: 50, data: { weapon } })),
  ])
  assert.equal(effects.zones.length, 0)
  assert.equal(effects.shots.length, 1)
})

test('defuse/explosion removes the C4 timer even when it has no coordinates', () => {
  const effects = prepareReplayEffects([
    { type: 'bomb_planted', tick: 100, data: { user_X: 0, user_Y: 0 } },
    { type: 'bomb_defused', tick: 190, data: {} },
  ])
  assert.equal(effects.zones[0].end, 100 + 40 * 64)
  assert.equal(effects.zones[0].stop, 190)
})

test('a coordinate-less C4 plant still creates the shared forty-second timer zone', () => {
  const effects = prepareReplayEffects([
    { type: 'bomb_planted', tick: 100, steamid: 'player-1', data: { site: 932, user_X: null, user_Y: null } },
  ])
  assert.equal(effects.zones.length, 1)
  assert.equal(effects.zones[0].end, 100 + 40 * 64)
  assert.equal(effects.zones[0].steamid, 'player-1')
})

test('C4 coordinates remain drawable when an older parser uses lowercase fields', () => {
  const effects = prepareReplayEffects([
    { type: 'bomb_planted', tick: 100, data: { user_x: '12.5', user_y: '24.5', user_z: '-8' } },
  ])
  assert.deepEqual(effects.zones[0].x, '12.5')
  assert.deepEqual(effects.zones[0].y, '24.5')
  assert.deepEqual(effects.zones[0].z, '-8')
  assert.ok(activeEffectZone(effects, 120, 'bomb'))
})

test('HUD and map use the same active C4 zone and rounded remaining seconds', () => {
  const effects = prepareReplayEffects([
    { type: 'bomb_planted', tick: 100, data: { x: 1, y: 2 } },
    // Older parser output can contain a duplicate plant row at the same tick.
    { type: 'bomb_planted', tick: 100, data: { x: 3, y: 4 } },
  ])
  const zone = activeEffectZone(effects, 100 + 6 * 64, 'bomb')
  assert.equal(zone, effects.zones[0])
  assert.equal(effectRemainingSeconds(zone, 100 + 6 * 64, 64), 34)
  assert.equal(formatEffectRemaining(zone, 100 + 6 * 64, 64), '34')
})
test('player_blind events become per-player blind intervals', () => {
  const events = [
    { type: 'player_blind', tick: 100, steamid: '765', data: { blind_duration: 2 } },
    { type: 'player_blind', tick: 300, steamid: '765', data: { blind_duration: 0 } },
  ]
  const effects = prepareReplayEffects(events, 64)
  assert.equal(blindAmount(effects, '765', 100), 1)
  assert.equal(blindAmount(effects, '765', 110), 1)
  assert.ok(Math.abs(blindAmount(effects, '765', 196) - (1 - .75) / .6) < .01)
  assert.equal(blindAmount(effects, '765', 228), 0)
  assert.equal(blindAmount(effects, 'other', 150), 0)
})
