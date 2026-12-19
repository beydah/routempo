import test from 'node:test';
import assert from 'node:assert/strict';
import {filterTrips,optimize,sample,validateWindow} from './engine.js';

const start = Date.parse('2026-12-15T23:50:00+03:00');
const time = m => start + m*60000;
const route = (d,a,mode='car') => ({depart:time(d),arrive:time(a),mode});
const options = {start,end:time(120),now:start};
test('baseline may be dominated, normalized balance is interior',()=>{
  const baseline=route(0,80), earliest=route(10,60), balanced=route(35,65), shortest=route(60,85);
  const set=[baseline,earliest,shortest,balanced,route(5,200),{...balanced}];
  assert.deepEqual(optimize(set,start),{baseline,earliest,balanced,shortest,frontier:[earliest,balanced,shortest]});
});
test('missing exact baseline and zero range',()=>{
  const r=route(1,5);
  assert.deepEqual(optimize([r],start),{baseline:null,earliest:r,shortest:r,balanced:r,frontier:[r]});
});
test('tie breaking does not depend on mode order',()=>{
  const a=route(0,10), b=route(0,10,'transit');
  assert.equal(optimize([b,a],start).balanced,a);
  assert.equal(optimize([a,b],start).balanced,a);
});
test('invalid and missing services',()=>{
  assert.deepEqual(optimize([null,{},route(-1,5),route(0,0),route(1,0),route(0,NaN)],start),
    {baseline:null,earliest:null,balanced:null,shortest:null,frontier:[]});
});
test('midnight Istanbul window is independent of machine timezone',()=>{
  assert.equal(time(15),Date.parse('2026-12-16T00:05:00+03:00'));
  validateWindow(start,time(15),start);
});
test('past or inverted windows rejected',()=>{
  assert.throws(()=>validateWindow(start,time(10),time(1)),RangeError);
  assert.throws(()=>validateWindow(time(2),start,start),RangeError);
});
test('coarse and refined times stay distinct and within request budget',async()=>{
  const calls=[];
  const result=await sample({...options,query:async depart=>{
    calls.push(depart);
    return [{depart,arrive:depart+60000,mode:'car'}];
  }});
  assert.equal(new Set(calls).size,8);
  assert.deepEqual(calls.slice(0,5),[0,30,60,90,120].map(time));
  assert.equal(calls[5],time(15));
  assert.equal(result.exhausted,true);
});
test('no requests when quota exhausted',async()=>{
  assert.equal((await sample({...options,budget:0,query:assert.fail})).requests,0);
});
test('single departure point sampled once',async()=>{
  assert.equal((await sample({...options,end:start,query:async()=>[]})).requests,1);
});
test('cancellation before first request',async()=>{
  await assert.rejects(sample({...options,signal:AbortSignal.abort(),query:assert.fail}),{name:'AbortError'});
});

const bus=(d,a)=>({...route(d,a,'transit'),walk:10,stops:[{line:'X'},{line:'Y'}]});
const bounds={start,end:time(30),lo:time(40),hi:time(50),vehicles:2,walk:10};
test('hard bounds include both endpoints and do not retime transit',()=>{
  const a=bus(0,40),b=bus(30,50),early=bus(1,39);
  const invalid=[bus(31,45),bus(-1,45),{...a,walk:11},{...a,walk:undefined},
    {...a,stops:[1,2,3]},route(0,45,'balloon'),bus(2,2)];
  assert.deepEqual(filterTrips([...invalid,b,a,early,{...b}],bounds),{matches:[a,b],near:[early]});
});
test('closest three ordered by deviation, even across Istanbul midnight',()=>{
  const near=[bus(0,51),bus(0,38),bus(1,53)];
  assert.deepEqual(filterTrips([bus(0,30),...near.toReversed()],bounds).near,near);
});
test('road duration preserved when shifted to first feasible arrival',()=>{
  const a=route(0,18),b=route(0,5,'bike');
  assert.deepEqual(filterTrips([a,b],bounds),{matches:[route(22,40)],near:[route(30,35,'bike')]});
  assert.equal(a.depart,start);
});
test('filter defaults, zero walking and invalid parameters',()=>{
  const a=bus(1,31);
  assert.deepEqual(filterTrips([a],options).matches,[a]);
  assert.deepEqual(filterTrips([a],{...bounds,walk:0}),{matches:[],near:[]});
  for (const bad of [{lo:time(51)},{vehicles:0},{walk:NaN},{end:time(-1)}])
    assert.throws(()=>filterTrips([],{...bounds,...bad}),RangeError);
});
test('normalize across evaluated valid set, deterministic ties and mode exclusion',()=>{
  const a=route(0,10),b=route(19,20),late=route(95,105);
  assert.equal(optimize([a,b,late,route(0,1,'unknown')],start).balanced,b);
  const x=bus(0,40),y={...x,detail:'Y'};
  assert.equal(optimize([y,x],start).balanced,x);
});
