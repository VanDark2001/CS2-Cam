const formatClock = seconds => {
  const total = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

// The service caches four requested ticks together. At the endpoint, request
// the next cache bucket so an earlier snapshot can never masquerade as the
// terminal frame. The service clamps that request to the true round end.
export function replaySampleRequestTick(tick, endTick) {
  const cursor = Math.floor(Number(tick) || 0), end = Number(endTick)
  return Number.isFinite(end) && end > 0 && cursor >= end ? Math.floor(end) + 4 : cursor
}

export function replayPauseTarget(replay, tick = replay.globalTick) {
  const now=Number(tick),rate=Number(replay.tickRate)||64
  for(const event of replay.events||[]) {
    if(event.type!=='replay_pause_skip')continue
    let data
    try {data=typeof event.data==='string'?JSON.parse(event.data):event.data} catch {continue}
    if(data?.source!=='network:CCSGameRules')continue
    const start=Number(data.start_tick),end=Number(data.end_tick),freeze=Number(data.freeze_end_tick),normal=Number(data.normal_freeze_seconds)
    if([start,end,freeze,normal].every(Number.isFinite)&&normal>0&&normal<=60&&start<end&&end<=Number(replay.endTick)&&freeze<=Number(replay.endTick)&&freeze-end===normal*rate&&now>=start&&now<end)return end
  }
  return null
}

export function replayFreezeEnd(replay) {
  const start = Number(replay.startTick)
  const end = Number(replay.roundEndTick ?? replay.endTick)
  const valid = tick => tick != null && Number.isFinite(Number(tick)) && Number(tick) >= start && Number(tick) <= end
  const events = (replay.events || []).filter(event => event.type === 'round_freeze_end' && valid(event.tick))
  if (events.length) return Math.min(...events.map(event => Number(event.tick)))
  return valid(replay.freezeEndTick) ? Number(replay.freezeEndTick) : null
}

export function replayCountdown(replay, { finalRound = false, bomb = false, bombRemaining = null, bombDefused = false, loading = false } = {}) {
  if (loading) return { text: '加载中', bomb: false }
  const now = Number(replay.globalTick)
  const terminal = (replay.events || []).filter(event => ['bomb_exploded','bomb_defused'].includes(event.type) && Number(event.tick) >= Number(replay.startTick) && Number(event.tick) <= now && Number(event.tick) <= Number(replay.endTick || Infinity)).sort((a,b)=>Number(b.tick)-Number(a.tick))[0]
  if (terminal?.type === 'bomb_exploded') return { text: '炸弹已爆炸', bomb: false, exploded: true }
  if (terminal?.type === 'bomb_defused') return { text: '炸弹已拆除', bomb: false, defused: true }
  if (replay.endTick && now >= Number(replay.endTick)) return { text: finalRound ? '比赛结束' : '回合结束', bomb: false }
  if (bombDefused) return { text: '炸弹已拆除', bomb: false, defused: true }
  if (bomb) return { text: bombRemaining != null && Number.isFinite(Number(bombRemaining)) ? `爆炸 ${formatClock(bombRemaining)}` : '炸弹已安放', bomb: true }
  const freezeEnd = replayFreezeEnd(replay)
  if (freezeEnd == null) return { text: '回合进行中', bomb: false }
  const tickRate = Number(replay.tickRate) > 0 ? Number(replay.tickRate) : 64
  if (now < freezeEnd) return { text: `购买 ${formatClock((freezeEnd - now) / tickRate)}`, bomb: false }
  return { text: `回合 ${formatClock(Math.max(0, 115 - (now - freezeEnd) / tickRate))}`, bomb: false }
}
