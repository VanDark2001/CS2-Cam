import test from 'node:test'
import assert from 'node:assert/strict'
import { runParserWorkers } from './parserQueue.js'

test('a failed import releases the batch, continues other files and can retry without restarting', async () => {
  const jobs = [{ id: 1 }, { id: 2 }], states = [], calls = []
  await runParserWorkers(jobs, 1, async job => {
    calls.push(job.id)
    if (job.id === 1) throw Error('parser exited 1')
    job.status = 'success'
  }, value => states.push(value))
  assert.deepEqual(calls, [1, 2])
  assert.equal(jobs[0].status, 'failed')
  assert.equal(jobs[1].status, 'success')
  assert.deepEqual(states, [true, false])
  await runParserWorkers([jobs[0]], 1, async job => { job.status = 'success' }, value => states.push(value))
  assert.equal(jobs[0].status, 'success')
  assert.deepEqual(states, [true, false, true, false])
})
