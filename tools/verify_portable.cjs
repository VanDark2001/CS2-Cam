// Isolated end-to-end acceptance for the packaged runtimes, not a developer DB.
// Optional --record creates one real full-round POV using the selected CS2.
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { pipeline } = require('node:stream/promises')

const args = process.argv.slice(2)
const option = name => args[args.indexOf(name) + 1]
const appDirectory = path.resolve(option('--app'))
const resources = path.join(appDirectory, 'resources')
const { PortableRuntime, execute } = require(path.join(resources, 'app', 'portable-runtime.cjs'))
const data = args.includes('--data') ? path.resolve(option('--data')) : path.join(path.dirname(appDirectory), `验收 数据-${randomUUID()}`)
const demo = path.resolve(option('--demo'))
const record = args.includes('--record')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
let runtime
const report = { data, appDirectory, steps: [] }

function request(route, method = 'GET', body) {
  return new Promise((resolve, reject) => {
    const serialized = body === undefined ? undefined : Buffer.from(JSON.stringify(body))
    const req = http.request({ hostname: '127.0.0.1', port: runtime.port, path: route, method,
      headers: serialized ? { 'Content-Type': 'application/json', 'Content-Length': serialized.length } : {} }, res => {
      let text = ''
      res.on('data', chunk => { text += chunk })
      res.on('end', () => {
        try { const value = JSON.parse(text); if (res.statusCode !== 200) throw new Error(JSON.stringify(value)); resolve(value) }
        catch (error) { reject(error) }
      })
    })
    req.on('error', reject)
    req.setTimeout(900000, () => req.destroy(new Error('Acceptance request timed out')))
    req.end(serialized)
  })
}
async function ready() {
  const deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    try { if ((await request('/api/health/db')).status === 'ok') return } catch {}
    await sleep(500)
  }
  throw new Error('Portable backend did not become ready')
}
async function waitMatches(count) {
  const deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    const matches = await request('/api/matches')
    if (matches.length === count) return matches
    await sleep(300)
  }
  throw new Error(`Match cache did not refresh to ${count} matches`)
}
function upload(route, file, filename) {
  return new Promise((resolve, reject) => {
    const boundary = `csdemo-${randomUUID()}`
    const preamble = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`)
    const ending = Buffer.from(`\r\n--${boundary}--\r\n`)
    const req = http.request({ hostname: '127.0.0.1', port: runtime.port, path: route, method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': preamble.length + fs.statSync(file).size + ending.length } }, res => {
      let text = ''
      res.on('data', chunk => { text += chunk })
      res.on('end', () => {
        try { const value = JSON.parse(text); if (res.statusCode !== 200) throw new Error(JSON.stringify(value)); resolve(value) }
        catch (error) { reject(error) }
      })
    })
    req.on('error', reject)
    req.setTimeout(900000, () => req.destroy(new Error('Upload/parse timed out')))
    req.write(preamble)
    const source = fs.createReadStream(file)
    source.once('error', error => req.destroy(error))
    source.once('end', () => req.end(ending))
    source.pipe(req, { end: false })
  })
}
async function waitJob(route, timeout = 900000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const job = await request(route)
    if (job.status === 'completed') return job
    if (job.status === 'failed') throw new Error(JSON.stringify(job))
    await sleep(2000)
  }
  throw new Error(`Job timed out: ${route}`)
}
async function download(route, destination) {
  const response = await new Promise((resolve, reject) => {
    const req = http.get({ hostname: '127.0.0.1', port: runtime.port, path: route }, resolve)
    req.on('error', reject)
  })
  assert.equal(response.statusCode, 200)
  await pipeline(response, fs.createWriteStream(destination))
}
async function main() {
  // Prevent fallback to build-machine Java/Python/ffmpeg executables.
  process.env.Path = `${process.env.SystemRoot}\\System32;${process.env.SystemRoot}`
  if (args.includes('--debug-recording')) process.env.CS2_POV_CONDEBUG = '1'
  runtime = new PortableRuntime(resources, data)
  await runtime.start()
  await ready()
  const initialMatches = await request('/api/matches')
  assert.ok(initialMatches.length <= 1)
  report.steps.push('independent database, bundled runtimes with system-only PATH')
  if (!initialMatches.length) {
    console.log('Portable database ready; parsing real Demo...')
    const parsed = await upload('/api/demos', demo, 'portable-acceptance.dem')
    assert.equal(parsed.status, 'parsed')
  }
  const matches = await waitMatches(1)
  assert.equal(matches.length, 1)
  const match = matches[0]
  const replay = await request(`/api/matches/${match.id}/replay?round=1&tick=0`)
  assert.equal(replay.players.length, 10)
  assert.ok(replay.roundCount > 0)
  report.matchId = match.id
  report.rounds = replay.roundCount
  report.steps.push('real Demo parsed; ten players; statistics and 2D replay readable')
  if (record) {
    runtime.saveRecordingPath('CS2_EXE', path.resolve(option('--cs2')))
    const player = replay.players.find(item => String(item.name).includes('Tw1st')) || replay.players[0]
    console.log('Recording a real full-round single-player POV...')
    const job = await request('/api/pov/export', 'POST', { matchId: match.id, round: 1, startTick: replay.startTick,
      endTick: replay.endTick, players: [{ steamid: String(player.steamid), name: player.name, slot: 1 }] })
    const completed = await waitJob(`/api/pov/export/${job.jobId}`)
    const saved = await request(`/api/pov/exports?matchId=${match.id}`)
    assert.equal(saved.length, 1)
    const file = path.join(completed.output, 'final.mp4')
    assert.ok(fs.statSync(file).size > 0)
    const probe = JSON.parse(await execute(runtime.env.FFPROBE_EXE, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file]))
    report.pov = { player: String(player.steamid), seconds: Number(probe.format.duration), streams: probe.streams }
    assert.ok(probe.streams.some(stream => stream.codec_type === 'video' && stream.width === 1920 && stream.height === 1080))
    assert.ok(probe.streams.some(stream => stream.codec_type === 'audio'))
    report.steps.push('full-round POV generated by bundled HLAE/Python/FFmpeg, discovered and readable')
  }
  console.log('Exporting and importing a real match package...')
  const exportJob = await request(`/api/matches/${match.id}/package`, 'POST', { scope: 'match', favorites: [] })
  await waitJob(`/api/match-packages/jobs/${exportJob.jobId}`)
  const packageFile = path.join(data, 'acceptance.csdemo')
  await download(`/api/match-packages/jobs/${exportJob.jobId}/file`, packageFile)
  const imported = await upload('/api/match-packages/import', packageFile, 'acceptance.csdemo')
  await waitJob(`/api/match-packages/jobs/${imported.jobId}`)
  assert.equal((await request('/api/matches')).length, 1)
  report.steps.push('full package export/import; duplicate match does not multiply data')
  await runtime.stop()
  console.log('Restarting after moving the data directory...')
  const moved = `${data}-移动后`
  fs.renameSync(data, moved)
  report.movedData = moved
  runtime = new PortableRuntime(resources, moved)
  await runtime.start()
  await ready()
  const afterMove = await request('/api/matches')
  assert.equal(afterMove.length, 1)
  assert.ok(fs.existsSync(afterMove[0].file))
  assert.ok(afterMove[0].file.startsWith(moved))
  if (record) assert.equal((await request(`/api/pov/exports?matchId=${match.id}`)).length, 1)
  report.steps.push('restart after Chinese/space directory move; original Demo and saved POV retain access')
  report.status = 'passed'
}
main().catch(error => { report.status = 'failed'; report.error = String(error.stack || error); console.error(error) }).finally(async () => {
  if (runtime) await runtime.stop()
  const output = path.join(path.dirname(appDirectory), 'portable-acceptance.json')
  fs.writeFileSync(output, JSON.stringify(report, null, 2))
  console.log(`ACCEPTANCE_REPORT=${output}`)
  if (report.status !== 'passed') process.exitCode = 1
})
