const test = require('node:test')
const assert = require('node:assert/strict')
const { initialWindowSize } = require('./window-size.cjs')

test('initial content remains 16:9 and fits common Windows work areas', () => {
  for (const workArea of [{ width: 2560, height: 1400 }, { width: 1920, height: 1040 }, { width: 1366, height: 728 }, { width: 1024, height: 700 }]) {
    const size = initialWindowSize(workArea)
    assert.equal(size.width * 9, size.height * 16)
    assert(size.width + 32 <= workArea.width)
    assert(size.height + 80 <= workArea.height)
    assert(size.minHeight <= size.height)
    assert(size.minWidth <= size.width)
  }
})
