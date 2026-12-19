import test from "node:test";
import assert from "node:assert/strict";
import { parsePlan, transit } from "./transit.js";
const start=Date.parse("2026-12-16T04:00:00Z");
const end=start+7200000;
const trip={
  startTime:"2026-12-16T04:05:00Z", endTime:"2026-12-16T04:17:00Z",
  legs:[{mode:"WALK",duration:60,legGeometry:{points:"??AA"}},
    {mode:"BUS",duration:600,routeShortName:"TEST",legGeometry:{points:"AACC"}}]
};
const parse = (...itineraries)=>parsePlan({itineraries},start,end);
test("baseline includes waiting for a later scheduled service",()=>{
  const [baseline,route]=parse(trip);
  assert.equal(baseline.depart,start);
  assert.equal(baseline.initialWait,5);
  assert.equal(baseline.wait,6);
  assert.equal(route.wait,1);
  assert.equal(route.walk,1);
  assert.equal(route.detail,"TEST");
  assert.deepEqual(route.path.at(-1),[3e-7,3e-7]);
});
test("ignore cancelled, walking-only, out-of-window and corrupted trips",()=>{
  assert.deepEqual(parse(
    {...trip,legs:[{...trip.legs[1],cancelled:true}]},
    {...trip,legs:trip.legs.slice(0,1)},
    {...trip,startTime:"2026-12-16T03:55:00Z"},
    {...trip,legs:[{...trip.legs[1],legGeometry:{points:"?"}}]}
  ),[]);
});
test("malformed and empty responses are distinct",()=>{
  assert.throws(()=>parsePlan({},start,end));
  assert.deepEqual(parse(),[]);
});
test("invalid inputs abort before networking",async()=>{
  await assert.rejects(transit({}, {},start,end), RangeError);
  await assert.rejects(transit({}, {},end,start), RangeError);
});
test("valid siblings survive null and cancelled journeys, preserve vehicle detail",()=>{
  const route=parse(null,{...trip,cancelled:true},{...trip,legs:[{...trip.legs[1],duration:null}]},trip)
  assert.equal(route.length,2)
  assert.equal(route[1].legs[1].duration,600)
  assert.equal(route[1].stops[0].mode,'BUS')
})
test("offset-aware query and malformed payload handling",async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url.searchParams.get('time'),new Date(start).toISOString())
    assert.equal(url.searchParams.get('searchWindow'),'7200')
    return Response.json({error:'malformed'})
  })
  await assert.rejects(transit({lat:41,lon:29},{lat:41.1,lon:29.1},start,end),/invalid response/)
})
