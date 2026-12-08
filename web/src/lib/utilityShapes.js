// Samples are discrete network observations. Seeking never interpolates toward
// a future footprint, and an observed empty footprint differs from missing data.
export function shapeAt(zone, tick) {
  const frames = zone.shapes || []
  let lo = 0, hi = frames.length - 1, found = -1
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (frames[mid].tick <= tick) { found = mid; lo = mid + 1 } else hi = mid - 1 }
  return found < 0 ? null : frames[found]
}

export function attachUtilityShapes(zones, events, tickRate) {
  const streams = new Map()
  for (const event of events) {
    if (event.type !== 'utility_shape' && event.type !== 'utility_shape_end') continue
    const data = event.payload, key = data.lifecycle
    if (!key || !['smoke', 'fire'].includes(data.kind)) continue
    if (!streams.has(key)) streams.set(key, { ...data, start: event.tick, frames: [], end: Infinity })
    const stream = streams.get(key)
    if (event.type === 'utility_shape_end') stream.end = Math.min(stream.end, event.tick)
    else stream.frames.push({ ...data, tick: event.tick })
  }
  for (const stream of streams.values()) {
    stream.frames.sort((a, b) => a.tick - b.tick)
    // Derive ignition times from past observations, once per lifecycle. Store
    // them on each frame so seeking never depends on previous draw calls.
    let activeCells = new Map()
    if (stream.kind === 'fire') for (const frame of stream.frames) {
      if (frame.state !== 'known' || !Array.isArray(frame.cells)) continue
      const next = new Map()
      frame.cellStarts = frame.cells.map(cell => {
        const key = cell.join(',')
        const start = activeCells.get(key) ?? frame.tick
        next.set(key, start)
        return start
      })
      activeCells = next
    }
    if (!stream.frames.length) continue
    let occupied = false
    for (const frame of stream.frames) {
      if (frame.state !== 'known') continue
      const nonempty = frame.kind === 'smoke' ? frame.layers?.all?.length > 0 : frame.cells?.length > 0
      if (nonempty) occupied = true
      else if (occupied) { stream.end = Math.min(stream.end, frame.tick); break }
    }
    // Entity indices can be reused. Each stream has a serial/lifecycle key and
    // is assigned to the nearest detonation within that actual lifetime.
    const candidates = zones.filter(zone => zone.kind === stream.kind && zone.entityId != null && String(zone.entityId) === String(stream.entity_id) && zone.start <= stream.start + tickRate && zone.end > stream.start)
    const zone = candidates.sort((a, b) => Math.abs(a.start - stream.start) - Math.abs(b.start - stream.start))[0]
    if (zone) {
      zone.shapes = stream.frames
      const observedEnd = Math.min(stream.end, zone.stop ?? Infinity)
      if (Number.isFinite(observedEnd)) zone.end = observedEnd
      zone.duration = zone.end - zone.start
      zone.steamid ||= String(stream.user_steamid || '')
    }
    else zones.push({ kind: stream.kind, x: stream.x, y: stream.y, z: stream.z, steamid: String(stream.user_steamid || ''), start: stream.start, end: Math.min(stream.end, stream.start + tickRate * (stream.kind === 'smoke' ? 18 : 7)), duration: tickRate * (stream.kind === 'smoke' ? 18 : 7), shapes: stream.frames })
  }
}

export function shapeHasFloor(shape, floor) {
  if (!shape || shape.state !== 'known') return true
  return shape.kind === 'smoke' ? Boolean(shape.layers?.[floor || 'all']?.length) : Boolean(shape.cells?.some(cell => !floor || (Number(cell[2]) < -495) === (floor === 'lower')))
}

// Trace the union, including holes and disconnected islands. Smoothing each
// individual voxel would leave visible seams inside the cloud.
export function smokeContours(runs) {
  const cells = new Set()
  for (const [y, x0, x1] of runs) for (let x = x0; x < x1; x++) cells.add(`${x},${y}`)
  const edges = [], outgoing = new Map()
  const add = (x, y, dx, dy, direction) => {
    const edge = { x, y, dx, dy, direction, used: false }
    edges.push(edge)
    const key = `${x},${y}`
    if (!outgoing.has(key)) outgoing.set(key, [])
    outgoing.get(key).push(edge)
  }
  for (const key of cells) {
    const [x, y] = key.split(',').map(Number)
    if (!cells.has(`${x},${y - 1}`)) add(x, y, 1, 0, 0)
    if (!cells.has(`${x + 1},${y}`)) add(x + 1, y, 0, 1, 1)
    if (!cells.has(`${x},${y + 1}`)) add(x + 1, y + 1, -1, 0, 2)
    if (!cells.has(`${x - 1},${y}`)) add(x, y + 1, 0, -1, 3)
  }
  const loops = [], preference = [1, 0, 3, 2]
  for (const first of edges) {
    if (first.used) continue
    const loop = []
    let edge = first
    while (edge && !edge.used) {
      edge.used = true
      loop.push([edge.x, edge.y])
      const candidates = (outgoing.get(`${edge.x + edge.dx},${edge.y + edge.dy}`) || []).filter(next => !next.used)
      edge = candidates.sort((a, b) => preference.indexOf((a.direction - edge.direction + 4) % 4) - preference.indexOf((b.direction - edge.direction + 4) % 4))[0]
    }
    if (loop.length >= 4) loops.push(loop)
  }
  return loops
}

export function smokeExpansion(elapsed) {
  const t = Math.max(0, Math.min(1, elapsed / 2.4))
  return t * t * (3 - 2 * t)
}

// Remove the one-voxel sawtooth before projecting. A short symmetric kernel
// follows each closed boundary separately, retaining holes and islands.
export function smoothSmokeLoop(loop) {
  if (loop.length < 8) return loop
  let points = loop
  const weights = [1, 4, 6, 4, 1]
  for (let pass = 0; pass < 2; pass++) points = points.map((_, i) => {
    const result = [0, 0]
    for (let offset = -2; offset <= 2; offset++) {
      const point = points[(i + offset + points.length) % points.length], weight = weights[offset + 2] / 16
      result[0] += point[0] * weight; result[1] += point[1] * weight
    }
    return result
  })
  return points
}

const contourCache = new WeakMap()
export function smokeTint(color) {
  if (!/^#[0-9a-f]{6}$/i.test(color || '')) return '#e3e8e5'
  const base = [235, 240, 237]
  return '#' + base.map((channel, i) => Math.round(channel * .65 + parseInt(color.slice(1 + i * 2, 3 + i * 2), 16) * .35).toString(16).padStart(2, '0')).join('')
}

export function fireCellGrowth(shape, index, tick, tickRate = 64) {
  const start = shape.cellStarts?.[index] ?? shape.tick
  if (!Number.isFinite(start) || !Number.isFinite(tick)) return 1
  const t = Math.max(0, Math.min(1, (tick - start) / ((tickRate > 0 ? tickRate : 64) * .65)))
  return t * t * (3 - 2 * t)
}

export function drawUtilityShape(ctx, shape, floor, project, color, elapsed = Infinity, timing = null) {
  if (!shape || shape.state !== 'known') return false
  ctx.beginPath()
  if (shape.kind === 'smoke') {
    const runs = shape.layers?.[floor || 'all']
    if (!Array.isArray(runs) || !Array.isArray(shape.origin) || !(shape.step > 0)) return false
    if (!contourCache.has(shape)) contourCache.set(shape, new Map())
    const cached = contourCache.get(shape), layer = floor || 'all'
    if (!cached.has(layer)) cached.set(layer, smokeContours(runs).map(smoothSmokeLoop))
    const loops = cached.get(layer)
    const x = Number(shape.x ?? shape.origin[0]), y = Number(shape.y ?? shape.origin[1])
    const center = project(x, y), edge = project(x + 12, y)
    const fringe = center && edge ? Math.hypot(edge.x - center.x, edge.y - center.y) : 0
    let extent = 0
    for (const loop of loops) {
      const points = loop.map(([cx, cy]) => project(shape.origin[0] + cx * shape.step, shape.origin[1] + cy * shape.step))
      if (points.some(point => !point)) continue
      const last = points.at(-1), first = points[0]
      ctx.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2)
      for (let i = 0; i < points.length; i++) {
        const p = points[i], q = points[(i + 1) % points.length]
        ctx.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2)
        if (center) extent = Math.max(extent, Math.hypot(p.x - center.x, p.y - center.y))
      }
      ctx.closePath()
    }
    const transform = ctx.getTransform?.()
    const deviceScale = transform ? Math.hypot(transform.a, transform.b) : 1
    ctx.save()
    ctx.filter = `blur(${fringe * deviceScale}px)`
    const tint = smokeTint(color)
    ctx.fillStyle = `${tint}b0`
    const progress = smokeExpansion(elapsed)
    if (progress < 1 && center && extent > 0) {
      const radius = Math.max(.01, extent * (.06 + .94 * progress) / .72)
      const reveal = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius)
      reveal.addColorStop(0, `${tint}b0`); reveal.addColorStop(.72, `${tint}b0`); reveal.addColorStop(1, `${tint}00`)
      ctx.fillStyle = reveal
      ctx.globalAlpha *= Math.min(1, Math.max(0, elapsed / .35))
    }
    ctx.fill('evenodd')
    ctx.restore()
  } else {
    if (!Array.isArray(shape.cells)) return false
    let softness = 0
    for (const [index, cell] of shape.cells.entries()) {
      if (floor && (Number(cell[2]) < -495) !== (floor === 'lower')) continue
      const p = project(cell[0], cell[1]), q = project(cell[0] + Number(shape.radius || 30), cell[1])
      if (!p || !q) continue
      const fullRadius = Math.hypot(q.x - p.x, q.y - p.y)
      const growth = fireCellGrowth(shape, index, timing?.tick, timing?.tickRate)
      const radius = fullRadius * growth
      if (radius <= 0) continue
      softness = Math.max(softness, fullRadius * .15)
      ctx.moveTo(p.x + radius, p.y); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
    }
    ctx.save()
    const transform = ctx.getTransform?.()
    const deviceScale = transform ? Math.hypot(transform.a, transform.b) : 1
    ctx.filter = `blur(${softness * deviceScale}px)`
    // A single union fill lets neighboring patches join naturally without
    // dark overlap rings, animated flame sprites or a global pulse.
    ctx.fillStyle = `${color}80`; ctx.fill()
    ctx.restore()
  }
  return true
}
