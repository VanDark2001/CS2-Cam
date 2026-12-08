// Every POV starts at the shared round origin, including legacy death clips.
export function povPlaybackSeconds(tick, startTick, tickRate = 64) {
  return Math.max(0, (Number(tick) - Number(startTick)) / tickRate)
}

export function povPlaybackTick(seconds, startTick, endTick, tickRate = 64) {
  return Math.max(Number(startTick), Math.min(Number(endTick), Number(startTick) + seconds * tickRate))
}

export function isPovAutomaticPause(video, switchingSource = false) {
  return switchingSource || video.ended
}

// `ended` can be cleared by seeking to duration. Use the shared clock too,
// so a short clip cannot stall the round or restart while held at its last frame.
export function isPovClipFinished(video, seconds) {
  return Number.isFinite(video.duration) && video.duration > 0 && seconds >= video.duration - 1 / 128
}
