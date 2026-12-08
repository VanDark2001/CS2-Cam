export function replayShortcut(event) {
  if (event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.defaultPrevented) return null
  if (event.target?.closest?.('input:not([type="range"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]),textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="dialog"]')) return null
  if (event.code === 'Space' || event.key === ' ') return { type: 'toggle' }
  if (/^[0-9]$/.test(event.key || '')) return { type: 'pov', number: event.key }
  return null
}
