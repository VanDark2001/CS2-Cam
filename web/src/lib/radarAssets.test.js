import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { radarMetadata, radarViewports, radarLayout, fitRadarViewport, radarCrops, isRadarImage } from './radarAssets.js'
import { radarPoint } from './replayRadar.js'

test('all bundled radars are 1024px square PNGs, not the map badges', () => {
  for (const map of Object.keys(radarMetadata)) {
    const radar = readFileSync(new URL(`../../public/maps/radar/${map}.png`, import.meta.url))
    const badge = readFileSync(new URL(`../../public/maps/${map}.png`, import.meta.url))
    assert.equal(radar.subarray(1, 4).toString(), 'PNG', map)
    assert.equal(radar.readUInt32BE(16), 1024, map)
    assert.equal(radar.readUInt32BE(20), 1024, map)
    assert.equal(radar.equals(badge), false, `${map} must not be its badge`)
  }
})
test('runtime rejects badges, failed images and non-square textures', () => {
  const image = { complete: true, naturalWidth: 1024, naturalHeight: 1024 }
  assert.equal(isRadarImage(image), true)
  for (const invalid of [null, { ...image, complete: false }, { ...image, naturalWidth: 512, naturalHeight: 512 }, { ...image, naturalHeight: 512 }]) assert.equal(isRadarImage(invalid), false)
})

test('every map viewport contains all measured room geometry', () => {
  const bounds = {
    de_ancient: [127,77,872,936], de_anubis: [152,27,886,985],
    de_cache: [31,176,965,875], de_dust2: [54,14,973,1004],
    de_inferno: [70,66,972,948], de_mirage: [105,157,943,873],
    de_nuke: [63,280,998,770], de_overpass: [163,20,934,1023],
    de_train: [29,69,1005,955], de_vertigo: [128,145,817,866],
  }
  for (const [map,[x0,y0,x1,y1]] of Object.entries(bounds)) {
    const crop = radarViewports[map]
    assert(crop.x>=0&&crop.y>=0&&crop.x+crop.width<=1024&&crop.y+crop.height<=1024,map)
    assert(crop.x<=x0&&crop.y<=y0&&crop.x+crop.width>x1&&crop.y+crop.height>y1,map)
  }
})

test('Nuke lower viewport includes floor-transition positions previously above its top edge', () => {
  const crop = radarCrops.de_nuke
  const observed = [498.124569,334.978141,729.126151,762.138951]
  assert(crop.x<=observed[0]&&crop.y<=observed[1])
  assert(crop.x+crop.width>=observed[2]&&crop.y+crop.height>=observed[3])
})
test('Anubis and current Train use their own game overview coordinates', () => {
  assert.deepEqual(radarMetadata.de_anubis, { x: -2796, y: 3328, scale: 5.22 })
  assert.deepEqual(radarMetadata.de_train, { x: -2308, y: 2078, scale: 4.082077 })
  for (const meta of Object.values(radarMetadata)) {
    assert.deepEqual(radarPoint(meta.x, meta.y, meta, 1024, 1024), { x: 0, y: 0 })
    const middle = radarPoint(meta.x + meta.scale * 512, meta.y - meta.scale * 512, meta, 1024, 1024)
    assert(Math.abs(middle.x - 512) < 1e-9)
    assert(Math.abs(middle.y - 512) < 1e-9)
  }
  assert.equal(radarPoint(0, 0, undefined, 1024, 1024), null)
  assert.equal(radarPoint(null, 0, radarMetadata.de_anubis, 1024, 1024), null)
})


test('all maps maximize uniform world scale within the available UI rectangle', () => {
  for (const map of Object.keys(radarViewports)) for (const [width,height] of [[868,650],[500,434],[1300,900]]) {
    const layout=radarLayout(map,width,height)
    assert(layout.width<=width && layout.height<=height+1e-6,map)
    assert(Math.abs(layout.width-width)<1.01 || Math.abs(layout.height-height)<1.01,map)
    const crop=radarViewports[map]
    assert(Math.abs(layout.width/crop.width-layout.mainHeight/crop.height)<1e-8,map)
    if(map==='de_nuke') assert(layout.mainHeight+8<layout.height,map)
    const mini=fitRadarViewport(crop,180,180)
    assert(Math.abs(180/mini.width-180/mini.height)<1e-8,map)
    assert(mini.x<=crop.x+1e-6 && mini.y<=crop.y+1e-6,map)
  }
  assert(radarLayout('de_cache',868,650).width>850)
  assert(radarLayout('de_mirage',868,650).width>750)
})


test('Nuke swapped main floors fit both real crops without stretching or covering UI', () => {
  for(const floor of ['upper','lower']) for(const [width,height] of [[830,650],[550,420]]) {
    const layout=radarLayout('de_nuke',width,height,false,floor)
    const crop=floor==='lower'?radarCrops.de_nuke:radarViewports.de_nuke
    assert(layout.width<=width && layout.height<=height+1e-6)
    assert(Math.abs(layout.width/crop.width-layout.mainHeight/crop.height)<1e-8)
  }
})
