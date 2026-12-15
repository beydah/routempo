import test from 'node:test';
import assert from 'node:assert/strict';
import {optimize,sample,validateWindow} from './engine.js';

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
