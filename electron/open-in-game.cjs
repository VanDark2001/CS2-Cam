const path = require('node:path')
const { execFile } = require('node:child_process')

async function openInGame(request, environment, requestJson, run = execFile) {
  if (!Number.isSafeInteger(request?.matchId) || request.matchId <= 0 || !Number.isSafeInteger(request?.tick) || request.tick < 0 || request.tick > 2147483647) throw new Error('无效的比赛或播放时刻')
  const steamid = String(request.steamid || '')
  if (steamid && !/^\d{1,20}$/.test(steamid)) throw new Error('无效的玩家身份')
  const target = await requestJson(`/api/desktop/game-target?matchId=${request.matchId}&tick=${request.tick}`)
  if (typeof target.demo_path !== 'string' || target.tick !== request.tick) throw new Error('Demo 定位信息无效')
  const script = path.join(environment.CS2_PROJECT_ROOT, 'tools', 'pov', 'open_demo.py')
  return new Promise((resolve, reject) => run(environment.CS2_PYTHON, [script, '--demo', target.demo_path, '--tick', String(target.tick), '--steamid', steamid],
    {env: environment, windowsHide: true, timeout: 150000, maxBuffer: 1024 * 1024}, (error, stdout, stderr) => {
      if (error) return reject(new Error(String(stderr || stdout || error.message).trim()))
      try {
        const result=JSON.parse(stdout.trim().split(/\r?\n/).at(-1))
        if(result.status!=='ready'||!Number.isFinite(result.tick)||Math.abs(result.tick-request.tick)>1)throw new Error('Unverified tick')
        resolve(result)
      }
      catch { reject(new Error('游戏未确认定位完成，请检查打开日志')) }
    }))
}
module.exports = {openInGame}
