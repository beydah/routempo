import {test} from 'node:test'
import assert from 'node:assert/strict'
import {windowFor,day,clock} from './time.js'
const args={date:'2027-01-31',start:'23:50',end:'00:50',lo:'00:10',hi:'01:25'}
test('Istanbul midnight and month boundary',()=>{
 const w=windowFor(args,0)
 assert.equal(w.end-w.start,3600000)
 assert.equal(day(w.lo),'2027-02-01')
 assert.equal(clock(w.hi),'01:25')
})
test('reject missed departure, broken dates and reversed windows',()=>{
 assert.throws(()=>windowFor(args,Date.parse('2027-02-01')),/past/)
 for(const patch of [{date:'2027-02-30'},{start:''},{end:'12:00'},{lo:'01:45'}])assert.throws(()=>windowFor({...args,...patch},0))
})