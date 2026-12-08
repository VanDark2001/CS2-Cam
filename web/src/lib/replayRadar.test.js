import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanRadarArtifacts, drawRadarMap, radarPoint } from './replayRadar.js'
import { radarMetadata, radarCrops, radarViewports, fitRadarViewport } from './radarAssets.js'

test('Mirage removes detached grid marks while retaining room pixels and thin connected edges', () => {
  const width = 40, height = 30, pixels = new Uint8ClampedArray(width * height * 4)
  const set = (x, y, alpha = 255) => pixels.set([68, 90, 100, alpha], (y * width + x) * 4)
  for (let y = 5; y < 25; y++) for (let x = 5; x < 25; x++) set(x, y)
  for (let x = 25; x < 30; x++) set(x, 12, 1)
  for (let y = 0; y < 30; y++) set(33, y, 3)
  set(38, 1)
  const original = pixels.slice()
  cleanRadarArtifacts(pixels, width, height)
  for (let y = 5; y < 25; y++) for (let x = 5; x < 25; x++) {
    const offset = (y * width + x) * 4
    assert.deepEqual(pixels.slice(offset, offset + 4), original.slice(offset, offset + 4))
  }
  assert.equal(pixels[(12 * width + 29) * 4 + 3], 1)
  assert.equal(pixels[(10 * width + 33) * 4 + 3], 0)
  assert.equal(pixels[(width + 38) * 4 + 3], 0)
})

test('Mirage rectangular viewport and square POV both keep identical X/Y world scale', () => {
  const crop=radarViewports.de_mirage
  for(const [w,h] of [[870,749],[180,180]]) {
    const view=fitRadarViewport(crop,w,h),base=radarMetadata.de_mirage,meta={...base,crop:view}
    const x=base.x+(crop.x+crop.width/2)*base.scale,y=base.y-(crop.y+crop.height/2)*base.scale
    const center=radarPoint(x,y,meta,w,h),east=radarPoint(x+100,y,meta,w,h),north=radarPoint(x,y+100,meta,w,h)
    assert(Math.abs(center.x-w/2)<1e-8 && Math.abs(center.y-h/2)<1e-8)
    assert(Math.abs((east.x-center.x)-(center.y-north.y))<1e-8)
  }
})

test('Nuke removes only the export frame before resampling and retains both floor projections', () => {
  const originalDocument = globalThis.document
  const canvases = []
  globalThis.document = {
    createElement() {
      const canvas = { width: 0, height: 0, clears: [] }
      canvas.getContext = () => ({
        drawImage() {},
        clearRect: (...args) => canvas.clears.push(args),
        // Outlining is optional; exercise its supported readback-failure path.
        getImageData() { throw new Error('No pixel readback in this renderer') },
      })
      canvases.push(canvas)
      return canvas
    },
  }
  try {
    const draws = []
    const ctx = { save() {}, restore() {}, drawImage: (...args) => draws.push(args) }
    const upper = { complete: true, naturalWidth: 1024, naturalHeight: 1024 }
    drawRadarMap(ctx, upper, 'de_nuke', 1200, 1200, radarMetadata.de_nuke)
    const texture = draws[0][0]
    assert.notEqual(texture, upper)
    assert.deepEqual([texture.width, texture.height], [1024, 1024])
    assert.deepEqual(texture.clears, [[0, 0, 1024, 1], [0, 1023, 1024, 1], [0, 0, 1, 1024], [1023, 0, 1, 1024]])
    assert.deepEqual(draws[0].slice(1), [0, 0, 1200, 1200])
    const meta = radarMetadata.de_nuke
    assert.deepEqual(radarPoint(meta.x + 512 * meta.scale, meta.y - 512 * meta.scale, meta, 1200, 1200), { x: 600, y: 600 })
    drawRadarMap(ctx, upper, 'de_nuke', 800, 800, meta)
    assert.equal(draws[2][0], texture, 'reuse the cleaned texture when resizing')

    const lower = { ...upper }
    const crop = radarCrops.de_nuke
    drawRadarMap(ctx, lower, 'de_nuke', 440, 440 * crop.height / crop.width, { ...meta, crop })
    assert.notEqual(draws[4][0], texture, 'each real floor keeps its own texture')
    assert.deepEqual(draws[4].slice(1, 7), [crop.x, crop.y, crop.width, crop.height, 0, 0])
    const centre = radarPoint(meta.x + (crop.x + crop.width / 2) * meta.scale, meta.y - (crop.y + crop.height / 2) * meta.scale, { ...meta, crop }, 440, 312)
    assert.deepEqual(centre, { x: 220, y: 156 })

    const other = { ...upper }
    drawRadarMap(ctx, other, 'de_anubis', 1100, 1100, radarMetadata.de_anubis)
    assert.notEqual(draws[6][0], other, 'other maps also use the artifact-cleaning cache')
    assert.equal(canvases.length, 6)
  } finally {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})
