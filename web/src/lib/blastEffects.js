// Display-only approximations. Network smoke occupancy is not optical density.
// All motion is derived from the Demo tick, never frame history or wall time.
const clamp = value => Math.max(0, Math.min(1, value))
const smooth = value => { const t = clamp(value); return t * t * (3 - 2 * t) }
const finite = value => value != null && Number.isFinite(Number(value))
export const C4_BLAST_SECONDS = 1.25
const C4_SMOKE_CLEAR_SECONDS = 4.2
export const C4_VISUAL_RADIUS = 720

export function blastOnFloor(blast, floor) {
  return !floor || (finite(blast.z) && (Number(blast.z) < -495) === (floor === 'lower'))
}

export function smokeDisruptions(zone, blasts, tick, tickRate = 64, floor = null, shape = null) {
  if (zone.kind !== 'smoke' || tick < zone.start || tick >= zone.end || !finite(zone.x) || !finite(zone.y)) return []
  const runs = shape?.state === 'known' ? shape.layers?.[floor || 'all'] : null
  if (Array.isArray(runs) && !runs.length) return []
  let reach = 144
  if (runs?.length && shape.origin && shape.step > 0) {
    reach = 0
    for (const [y, x0, x1] of runs) {
      for (const x of [x0, x1]) reach = Math.max(reach, Math.hypot(shape.origin[0] + x * shape.step - Number(zone.x), shape.origin[1] + y * shape.step - Number(zone.y)))
    }
    reach += shape.step
  }
  return (blasts || []).flatMap(blast => {
    const age = (tick - blast.start) / tickRate, c4 = blast.kind === 'c4'
    const duration = c4 ? C4_SMOKE_CLEAR_SECONDS : 2.8
    if (age <= 0 || tick >= blast.start + duration * tickRate || blast.start < zone.start || blast.start >= zone.end || !blastOnFloor(blast, floor)) return []
    if (!finite(blast.x) || !finite(blast.y)) return []
    if (!floor && finite(zone.z) && finite(blast.z) && Math.abs(Number(zone.z) - Number(blast.z)) > 280) return []
    const radius = (c4 ? 720 : 230) * smooth(age / (c4 ? .24 : .14))
    if (Math.hypot(Number(zone.x) - Number(blast.x), Number(zone.y) - Number(blast.y)) > radius + reach) return []
    const recovery = smooth((age - (c4 ? 1 : .75)) / (duration - (c4 ? 1 : .75)))
    return [{ x: Number(blast.x), y: Number(blast.y), radius: radius * (1 - .55 * recovery), opacity: 1 - recovery, age, seed: blast.start * .013 }]
  })
}

const smokeLayers = new WeakMap()
function smokeLayer(ctx) {
  if (!ctx.canvas || !ctx.getTransform || !ctx.drawImage) return null
  let layer = smokeLayers.get(ctx)
  if (!layer) {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1)
      : typeof document !== 'undefined' ? document.createElement('canvas') : null
    if (!canvas) return null
    const paint = canvas.getContext('2d')
    if (!paint) return null
    layer = { canvas, paint }; smokeLayers.set(ctx, layer)
  }
  if (layer.canvas.width !== ctx.canvas.width) layer.canvas.width = ctx.canvas.width
  if (layer.canvas.height !== ctx.canvas.height) layer.canvas.height = ctx.canvas.height
  return layer
}

// Never destination-out the map itself. Isolate just this smoke cloud, then
// composite it back with its original alpha, transform and existing clipping.
export function drawDisruptedSmoke(ctx, paintSmoke, disturbances, project) {
  const layer = disturbances.length ? smokeLayer(ctx) : null
  if (!layer) { paintSmoke(ctx); return }
  const { canvas, paint } = layer, matrix = ctx.getTransform()
  paint.setTransform(1, 0, 0, 1, 0, 0); paint.clearRect(0, 0, canvas.width, canvas.height)
  paint.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f)
  paint.globalAlpha = 1; paint.globalCompositeOperation = 'source-over'
  paintSmoke(paint)
  paint.save(); paint.globalCompositeOperation = 'destination-out'
  for (const cut of disturbances) {
    const p = project(cut.x, cut.y), q = project(cut.x + cut.radius, cut.y)
    if (!p || !q) continue
    const radius = Math.hypot(q.x - p.x, q.y - p.y)
    if (!(radius > 0)) continue
    const erase = (x, y, r, opacity, core) => {
      const mask = paint.createRadialGradient(x, y, 0, x, y, r)
      mask.addColorStop(0, `rgba(0,0,0,${opacity})`)
      mask.addColorStop(core, `rgba(0,0,0,${opacity})`)
      mask.addColorStop(1, 'rgba(0,0,0,0)')
      paint.fillStyle = mask; paint.beginPath(); paint.arc(x, y, r, 0, Math.PI * 2); paint.fill()
    }
    erase(p.x, p.y, radius, cut.opacity, .6)
    // Overlapping soft lobes give the edge a slow curl and wispy refill,
    // keeping it smooth at every zoom rather than carving a jagged polygon.
    for (let i = 0; i < 9; i++) {
      const angle = i * Math.PI * 2 / 9 + cut.age * .32 + cut.seed
      const orbit = radius * (.65 + .06 * Math.sin(i * 2.3 + cut.age * 2))
      erase(p.x + Math.cos(angle) * orbit, p.y + Math.sin(angle) * orbit, radius * .36, cut.opacity * .8, .12)
    }
  }
  paint.restore()
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(canvas, 0, 0); ctx.restore()
}

export function c4BlastState(blast, tick, tickRate = 64) {
  const age = (tick - blast.start) / tickRate
  if (age < 0 || tick >= blast.start + C4_BLAST_SECONDS * tickRate || !finite(blast.x) || !finite(blast.y)) return null
  const progress = clamp(age / C4_BLAST_SECONDS)
  return { age, radius: .06 + .94 * (1 - (1 - progress) ** 3), opacity: (1 - progress) ** 1.5, flash: 1 - smooth(age / .18) }
}

export function drawC4Blast(ctx, blast, tick, tickRate, project) {
  const state = c4BlastState(blast, tick, tickRate)
  if (!state) return
  // Display radius only. No verified m_flBombRadius has been imported yet.
  const center = project(blast.x, blast.y), edge = project(Number(blast.x) + C4_VISUAL_RADIUS, blast.y)
  if (!center || !edge) return
  const scale = Math.hypot(edge.x - center.x, edge.y - center.y)
  if (!(scale > 0)) return
  const radius = scale * state.radius
  ctx.save()
  ctx.globalAlpha = state.opacity
  const glow = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius)
  glow.addColorStop(0, '#ffe3b455'); glow.addColorStop(.65, '#e9bd7730'); glow.addColorStop(1, '#d89f5e00')
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(center.x, center.y, radius, 0, Math.PI * 2); ctx.fill()
  ctx.setLineDash([]); ctx.strokeStyle = '#ffe7bcc0'; ctx.lineWidth = Math.max(1, scale * .012)
  ctx.beginPath(); ctx.arc(center.x, center.y, radius, 0, Math.PI * 2); ctx.stroke()
  ctx.strokeStyle = '#ffdd9d50'; ctx.lineWidth = Math.max(.6, scale * .006)
  ctx.beginPath(); ctx.arc(center.x, center.y, radius * .84, 0, Math.PI * 2); ctx.stroke()
  if (state.flash > 0) {
    const coreRadius = scale * (.08 + .15 * smooth(state.age / .18))
    const flash = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, coreRadius)
    flash.addColorStop(0, '#fff8e9'); flash.addColorStop(.2, '#ffd39fc0'); flash.addColorStop(1, '#efab6500')
    ctx.globalAlpha = state.flash; ctx.fillStyle = flash; ctx.beginPath(); ctx.arc(center.x, center.y, coreRadius, 0, Math.PI * 2); ctx.fill()
  }
  ctx.restore()
}
