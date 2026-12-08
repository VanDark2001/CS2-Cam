const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {openDemoFolder,toolDownloadLink} = require('./settings-actions.cjs')
const {PortableRuntime} = require('./portable-runtime.cjs')

test('Demo folder opens the actual data/uploads directory and reports shell failures',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'csdemo-folder-'))
  try {
    const result=await openDemoFolder(root,async folder=>{assert.equal(folder,path.join(root,'uploads'));assert(fs.statSync(folder).isDirectory());return ''})
    assert.equal(result.path,path.join(root,'uploads'))
    await assert.rejects(openDemoFolder(root,async()=> 'access denied'),/access denied/)
  } finally {fs.rmSync(root,{recursive:true,force:true})}
})
test('download links are fixed publisher sources, and obsolete speeds are ignored',()=>{
  assert.match(toolDownloadLink('FFMPEG_EXE',1),/^https:\/\/www.gyan.dev\//)
  assert.match(toolDownloadLink('HLAE_EXE',1),/^https:\/\/github.com\/advancedfx\//)
  assert.throws(()=>toolDownloadLink('file:///secret',0))
  assert.throws(()=>toolDownloadLink('HLAE_EXE',-1))
  const runtime=new PortableRuntime('unused','unused');runtime.settings={recording:{speed:'4',bitrate:'20'}}
  assert.equal(runtime.recordingSettings().speed,'1');assert.equal(runtime.recordingSettings().bitrate,'20')
})
