const fs = require('node:fs')
const path = require('node:path')
const downloads = require('./tool-downloads.json')

async function openDemoFolder(data, openPath) {
  const folder = path.resolve(data, 'uploads')
  fs.mkdirSync(folder, { recursive:true })
  const error = await openPath(folder)
  if (error) throw new Error(error)
  return { path:folder }
}
function toolDownloadLink(key, index) {
  const link = downloads[key]?.links?.[index]
  if (!link || !Number.isInteger(index)) throw new Error('无效的下载来源')
  return link.url
}
module.exports = { openDemoFolder, toolDownloadLink }
