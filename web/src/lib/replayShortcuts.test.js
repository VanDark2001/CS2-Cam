import test from 'node:test'
import assert from 'node:assert/strict'
import { replayShortcut } from './replayShortcuts.js'
import { radarNumbers } from './replayRadar.js'

test('space and all radar numbers map to transport and the same player identity', () => {
  assert.deepEqual(replayShortcut({ key:' ', code:'Space' }), { type:'toggle' })
  const players=Array.from({length:10},(_,i)=>({steamid:String(100+i),teamNumber:i<5?2:3}))
  const numbers=radarNumbers(players)
  for(const [steamid,number] of numbers){
    const action=replayShortcut({key:number})
    assert.equal(action.type,'pov')
    assert.equal([...numbers].find(([,n])=>n===action.number)[0],steamid)
  }
  for(const event of [{key:'1',repeat:true},{key:'1',isComposing:true},{key:'1',ctrlKey:true},{key:'1',altKey:true},{key:'1',metaKey:true},{key:'1',shiftKey:true},{key:'1',target:{closest:()=>({})}},{key:'a'}]) assert.equal(replayShortcut(event),null)
})
