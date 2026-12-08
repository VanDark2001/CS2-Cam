const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

test('game jump waits for Demo load then seeks to absolute tick and pauses without recording',async()=>{
  let tick=0, callback, playing=false
  const commands=[],messages=[]
  const reports=[]
  const mirv={events:{clientFrameStageNotify:{on:(_id,fn)=>callback=fn}},
    connect_async:async()=>({in:{next:async()=>null},out:{send:async raw=>reports.push(JSON.parse(raw))}}),
    getDemoTick:()=>tick,isPlayingDemo:()=>playing,message:msg=>messages.push(msg),
    exec:command=>{commands.push(command);if(command.includes('demo_gototick'))tick=86432}}
  const source=fs.readFileSync(path.join(__dirname,'open_demo.js'),'utf8').replace('__CONFIG__',JSON.stringify({demo_path:'a.dem',tick:86432,steamid:''}))
  vm.runInNewContext(source,{mirv,Date,JSON,Math})
  await Promise.resolve();await Promise.resolve()
  for(let i=0;i<150;i++)callback({curStage:12,isBefore:false})
  assert.ok(!commands.some(c=>c.includes('demo_gototick')))
  playing=true;tick=10
  for(let i=0;i<160;i++)callback({curStage:12,isBefore:false})
  assert.ok(commands.includes('demo_pause; demo_gototick 86432'))
  assert.equal(commands.at(-1),'demo_pause')
  assert.ok(messages.some(m=>m.includes('"tick":86432')))
  assert.equal(reports[0].tick,86432)
  assert.ok(!commands.some(c=>c.includes('record start')))
})
