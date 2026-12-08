// User notes use normalized radar coordinates, independent of canvas size/DPR.
export const MAX_STROKES = 128
export const MAX_POINTS = 6000
export function annotationPoint(event, bounds) {
  if (!(bounds?.width > 0) || !(bounds?.height > 0)) return null
  const x = (event.clientX - bounds.left) / bounds.width, y = (event.clientY - bounds.top) / bounds.height
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1
    ? [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000] : null
}
export function cleanAnnotations(value) {
  if (!Array.isArray(value)) return []
  const strokes = []; let count = 0
  for (const stroke of value.slice(0, MAX_STROKES)) {
    if (!['upper', 'lower'].includes(stroke?.floor) || !Array.isArray(stroke.points)) continue
    const points = []
    for (const point of stroke.points) {
      if (count >= MAX_POINTS) break
      if (!Array.isArray(point) || point.length !== 2 || !point.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)) continue
      points.push(point.map(n => Math.round(n * 10000) / 10000)); count++
    }
    if (points.length) strokes.push({ floor: stroke.floor, points })
    if (count >= MAX_POINTS) break
  }
  return strokes
}
export function drawAnnotations(ctx, strokes, floor, width, height) {
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, width, height); ctx.clip()
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  // A dark outline keeps the yellow note legible in both themes and over sites.
  for (const stroke of strokes) {
    if (stroke.floor !== floor || !stroke.points.length) continue
    for (const [color, size] of [['#19201f', 5], ['#f6df53', 2.5]]) {
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = size
      ctx.beginPath()
      stroke.points.forEach(([x, y], i) => i ? ctx.lineTo(x * width, y * height) : ctx.moveTo(x * width, y * height))
      if (stroke.points.length === 1) { const [x,y] = stroke.points[0]; ctx.arc(x * width, y * height, size / 2, 0, Math.PI * 2); ctx.fill() }
      else ctx.stroke()
    }
  }
  ctx.restore()
}
