import test from 'node:test'
import assert from 'node:assert/strict'
import {expandRoadWindow, historicalSpeed, interpolatedSpeed} from './history.js'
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
test('expandRoadWindow models weekday congestion curve across departure window',()=>{
  const start=Date.parse('2026-12-21T06:00:00+03:00')
  const end=Date.parse('2026-12-21T09:00:00+03:00')
  const base={mode:'car',depart:start,arrive:start+1_800_000,km:14,path:[[41,29],[41.05,29.02]]}
  const expanded=expandRoadWindow(base,start,end,15)
  assert.ok(expanded.length>=12)
  const early=expanded[0]
  const rush=expanded.find(r=>r.depart===Date.parse('2026-12-21T08:30:00+03:00'))
  assert.ok(rush && (rush.arrive-rush.depart)>(early.arrive-early.depart))
  assert.ok(interpolatedSpeed(start+1800_000).kmh>0)
})
