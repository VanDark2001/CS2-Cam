export async function runParserWorkers(pending, concurrency, parseJob, setRunning) {
  let cursor = 0
  setRunning(true)
  try {
    const worker = async () => {
      while (cursor < pending.length) {
        const job = pending[cursor++]
        try { await parseJob(job) }
        catch (error) { job.status = 'failed'; job.message = error?.message || '解析失败，可直接重试' }
      }
    }
    const count = Math.min(Math.max(1, Number(concurrency) || 1), pending.length)
    await Promise.all(Array.from({ length: count }, worker))
  } finally { setRunning(false) }
}
