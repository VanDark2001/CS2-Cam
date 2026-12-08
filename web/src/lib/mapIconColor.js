// 统计图表按地图图标主色取色：运行时从 /maps/<code>.png 提取代表色，
// 并把亮度与饱和度钳制到图表可读区间；失败时回退到固定色板轮询。
import { assetUrl } from './presentation'

const FALLBACK = ['#c6ca4c', '#4c8de8', '#f4c65d', '#f06b78', '#8f71e8', '#55b7c8']
const cache = new Map()

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > .5 ? d / (2 - max - min) : d / (max + min)
  let h
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
  else if (max === g) h = ((b - r) / d + 2) / 6
  else h = ((r - g) / d + 4) / 6
  return [h, s, l]
}

function hueToRgb(p, q, t) {
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

function hslToRgb(h, s, l) {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  return [hueToRgb(p, q, h + 1 / 3) * 255, hueToRgb(p, q, h) * 255, hueToRgb(p, q, h - 1 / 3) * 255]
}

const toHex = n => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')

// 把图标里提出的颜色压进可读区间：保持色相，亮度 42%-60%、饱和度 45%-85%，
// 深浅两种主题下都能和背景拉开对比。
export function normalizeChartColor(r, g, b) {
  const [h, s, l] = rgbToHsl(r, g, b)
  const [rr, gg, bb] = hslToRgb(h, Math.max(.45, Math.min(.85, s)), Math.max(.42, Math.min(.60, l)))
  return `#${toHex(rr)}${toHex(gg)}${toHex(bb)}`
}

function extractDominant(image) {
  const size = 32
  const canvas = document.createElement('canvas')
  canvas.width = size; canvas.height = size
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(image, 0, 0, size, size)
  const { data } = ctx.getImageData(0, 0, size, size)
  // 按饱和度与适中亮度加权投票，透明像素不参与；取票数前 15% 像素做均值。
  const votes = []
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]
    if (a < 200) continue
    const r = data[i], g = data[i + 1], b = data[i + 2]
    const max = Math.max(r, g, b), min = Math.min(r, g, b)
    const sat = max === 0 ? 0 : (max - min) / max
    if (sat < .2) continue
    const lum = (max + min) / 510
    votes.push({ r, g, b, weight: sat * (0.35 + 0.65 * (1 - Math.abs(lum - .5) * 2)) })
  }
  if (!votes.length) return null
  votes.sort((x, y) => y.weight - x.weight)
  const top = votes.slice(0, Math.max(1, Math.ceil(votes.length * .15)))
  const sum = top.reduce((acc, v) => ({ r: acc.r + v.r * v.weight, g: acc.g + v.g * v.weight, b: acc.b + v.b * v.weight, w: acc.w + v.weight }), { r: 0, g: 0, b: 0, w: 0 })
  return normalizeChartColor(sum.r / sum.w, sum.g / sum.w, sum.b / sum.w)
}

function loadIcon(map) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = assetUrl(`/maps/${map}.png`)
  })
}

// 返回 { [map]: '#rrggbb' }；单图失败回退到固定色板（按传入顺序轮询）。
export async function mapIconColors(maps) {
  const result = {}
  await Promise.all((maps || []).map(async (map, index) => {
    const key = String(map || '').toLowerCase()
    if (!key) return
    if (cache.has(key)) { result[key] = cache.get(key); return }
    try {
      const color = extractDominant(await loadIcon(key))
      if (color) { cache.set(key, color); result[key] = color; return }
    } catch { /* icon 缺失时走回退色 */ }
    result[key] = FALLBACK[index % FALLBACK.length]
  }))
  return result
}
