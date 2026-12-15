import test from 'node:test'
import assert from 'node:assert/strict'
import {demand} from './demand.js'
import profiles from './demand-data.js'
test('Ordinal weekday profiles, Istanbul time, unavailable weekends',()=>{
  const time=Date.parse('2026-12-18T00:00:00+03:00')
  assert.equal(demand('',time),null)
  assert.ok(Object.keys(profiles).length>100)
  for(const [line,values] of Object.entries(profiles)){
    assert.equal(values.length,24)
    assert.equal(demand(line,time+86400000),null)
    for(let i=0;i<24;i++){
      assert.equal(demand(line,time+3600000*i),values[i])
      assert.ok(values[i]===null || Number.isInteger(values[i]) && values[i]>=0 && values[i]<=100)
    }
  }
})
