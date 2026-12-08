import test from 'node:test'
import assert from 'node:assert/strict'
import { annotationPoint, cleanAnnotations, MAX_POINTS, MAX_STROKES } from './replayAnnotations.js'
const stroke = {floor:'upper',points:[[.25,.4],[.5,.6]]}
test('map coordinates respect scaled bounds and reject outside movement',()=>{
 const bounds={left:100,top:50,width:400,height:200}
 assert.deepEqual(annotationPoint({clientX:200,clientY:150},bounds),[.25,.5])
 for(const [clientX,clientY] of [[99,150],[501,150],[200,49],[200,251],[NaN,150]]) assert.equal(annotationPoint({clientX,clientY},bounds),null)
 assert.equal(annotationPoint({clientX:100,clientY:50},{...bounds,width:0}),null)
})
test('stored strokes are bounded, copied, and separated by floor',()=>{
 assert.deepEqual(cleanAnnotations([stroke,{floor:'lower',points:[[1,0]]},{floor:'other',points:[[.1,.2]]}]),[stroke,{floor:'lower',points:[[1,0]]}])
 assert.deepEqual(cleanAnnotations([{floor:'upper',points:[[NaN,.1],[-1,.1],['.1',.2],[.1,.2,3],[.1,.2]]}]),[{floor:'upper',points:[[.1,.2]]}])
 assert.equal(cleanAnnotations(Array.from({length:MAX_STROKES+5},()=>stroke)).length,MAX_STROKES)
 assert.equal(cleanAnnotations([{floor:'upper',points:Array.from({length:MAX_POINTS+1},()=>[.2,.3])}])[0].points.length,MAX_POINTS)
 const copy=cleanAnnotations([stroke]);copy[0].points[0][0]=0;assert.equal(stroke.points[0][0],.25)
})
