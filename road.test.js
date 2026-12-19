import test from 'node:test'
import assert from 'node:assert/strict'
import {road,search} from './road.js'

const a = {lat:41,lon:29}
const b = {lat:41.02,lon:29.02}
test('Rejects invalid road endpoints, modes and time',async()=>{
  await assert.rejects(road(a,{lat:0,lon:0},0,'foot'),RangeError)
  await assert.rejects(road(a,b,1,'invalid'),RangeError)
  await assert.rejects(road(a,b,NaN,'car'),RangeError)
  assert.deepEqual(await search(' '),[])
})
test('Photon limits returned places to Istanbul, retaining the district',async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url.searchParams.get('q'),'Meydan')
    return Response.json({features:['İstanbul','Kocaeli'].map(state=>({
      properties:{state,name:'Meydan',city:'Beyoğlu'},geometry:{coordinates:[29,41]}
    }))})
  })
  assert.deepEqual(await search('Meydan'),[{...a,name:'Meydan, Beyoğlu'}])
})
test('OSRM converts GeoJSON, seconds and metres; route requests stay serialized',async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(Date.now())
    assert.equal(url.host,'routing.openstreetmap.de')
    return Response.json({code:'Ok',routes:[{duration:90,distance:1200,geometry:{coordinates:[[29,41],[29.02,41.02]]}}]})
  })
  const [cars,bikes]=await Promise.all(['car','bike'].map(mode=>road(a,b,1000,mode)))
  assert.deepEqual(cars,[{depart:1000,arrive:91000,path:[[41,29],[41.02,29.02]],km:1.2,mode:'car'}])
  assert.equal(bikes[0].mode,'bike')
  assert.ok(calls[1]-calls[0]>=1000)
})
test('Aborted request never starts',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected request')})
  await assert.rejects(road(a,b,1,'car',AbortSignal.abort()),{name:'AbortError'})
  assert.equal(fetch.mock.calls.length,0)
})
test('Recover blocked Photon via MOTIS without leaking out-of-area results',async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(url.host)
    if(url.host==='photon.komoot.io')throw new TypeError('Network error')
    return Response.json([{lat:41,lon:29,country:'TR',name:'Station',areas:[{adminLevel:6,name:'Test'}]},null,{lat:1,lon:1,country:'TR',name:'Wrong'}])
  })
  assert.deepEqual(await search('Station'),[{...a,name:'Station, Test'}])
  assert.deepEqual(calls,['photon.komoot.io','api.transitous.org'])
})
test('NoSegment is an empty itinerary and throttling is a provider error',async t=>{
  t.mock.method(globalThis,'fetch',async url=>url.pathname.includes('routed-car')
    ?Response.json({code:'NoSegment'},{status:400}):new Response(null,{status:429}))
  assert.deepEqual(await road(a,b,1000,'car'),[])
  await assert.rejects(road(a,b,1000,'bike'),{status:429})
})
