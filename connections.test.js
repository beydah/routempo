import {connections} from './connections.js'
import {test} from 'node:test'
import assert from 'node:assert/strict'
test('station guide respects directed transfers and vehicle cap',()=>{
 const a={lat:41.059737,lon:28.927861}, b={lat:41.037823,lon:28.985325}
 assert.equal(connections(a,b,1),undefined)
 assert.equal(connections(b,a),undefined)
 const plan=connections(a,b,2)
 assert.equal(plan[0].b.id,plan[1].a.id)
 assert.equal(plan[1].line,'55T')
 assert.equal(connections({lat:41,lon:29},b),undefined)
})