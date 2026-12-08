const test = require('node:test')
const assert = require('node:assert/strict')
const {openInGame} = require('./open-in-game.cjs')
const env={CS2_PROJECT_ROOT:'C:/project',CS2_PYTHON:'python.exe'}
test('game open uses a backend-resolved Demo and absolute tick without shell commands', async()=>{
  const result=await openInGame({matchId:5,tick:85432,steamid:'76561198185762128'},env,async url=>{
    assert.equal(url,'/api/desktop/game-target?matchId=5&tick=85432')
    return {demo_path:'C:/demo files/本场.dem',tick:85432}
  },(exe,args,options,done)=>{
    assert.equal(exe,'python.exe');assert.equal(options.shell,undefined)
    assert.deepEqual(args.slice(1),['--demo','C:/demo files/本场.dem','--tick','85432','--steamid','76561198185762128'])
    done(null,'{"status":"ready","tick":85432,"playerFound":true}\n','')
  })
  assert.equal(result.tick,85432)
})
test('bad input and unverified launch failures are visible',async()=>{
  for(const request of [{matchId:1,tick:NaN},{matchId:1,tick:-2},{matchId:1,tick:2,steamid:';quit'}])await assert.rejects(openInGame(request,env,()=>{throw Error('must not fetch')}),/无效/)
  await assert.rejects(openInGame({matchId:1,tick:5},env,async()=>({demo_path:'a.dem',tick:5}),(_exe,_args,_options,done)=>done(Error('failed'),'','CS2 正在运行')),/CS2 正在运行/)
})
