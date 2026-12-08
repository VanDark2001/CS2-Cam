// Content starts at 16:9; reserve room for the native title bar/menu/taskbar.
// Resizing and maximization remain unrestricted after the initial launch.
function initialWindowSize(workArea) {
  const units = Math.max(1, Math.floor(Math.min(100, (workArea.width - 32) / 16, (workArea.height - 80) / 9)))
  const width = units * 16, height = units * 9
  return { width, height, useContentSize: true, minWidth: Math.min(820, width), minHeight: Math.min(620, height) }
}
module.exports = { initialWindowSize }
