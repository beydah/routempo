import test from 'node:test'
import assert from 'node:assert/strict'
import {historicalSpeed} from './history.js'
test('Istanbul midnight changes weekday to weekend',()=>{
  const time=Date.parse('2026-12-18T21:00:00Z')
  assert.equal(historicalSpeed(time-1).weekend,false)
  assert.equal(historicalSpeed(time).weekend,true)
  assert.equal(historicalSpeed(time).hour,0)
  assert.throws(()=>historicalSpeed(null),RangeError)
})
test('All 48 profiles have enough records',()=>{
  const start=Date.parse('2026-12-18T00:00:00+03:00')
  for(let i=0;i<48;i++) {
    const result=historicalSpeed(start+3600000*i)
    assert.equal(result.hour,i%24)
    assert.equal(result.weekend,i>=24)
    assert.ok(result.samples>=360 && result.kmh>0)
  }
})
