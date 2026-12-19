// Opt-in provider check. Do not schedule in CI. Public district centers from Photon / OSM.
import {road} from './road.js'
import {transit} from './transit.js'
import {setTimeout as pause} from 'node:timers/promises'
import assert from 'node:assert/strict'
// Transitous requires application and contact identification outside browsers.
const nativeFetch=globalThis.fetch
globalThis.fetch=(url,options)=>nativeFetch(url,{...options,headers:{...options?.headers,'User-Agent':'Routempo/0.2 (https://github.com/beydah/routempo)' }})
const locations=[
 ['Kadıköy',40.9912955,29.0245631],['Levent',41.0815723,29.0169502],
 ['Üsküdar',41.0265498,29.0151321],['Beşiktaş',41.0428465,29.0075283],
 ['Mecidiyeköy',41.0700421,28.9962529],['Bakırköy',40.9782585,28.8744461],
 ['Kartal',40.8885036,29.18589],['Taksim',41.0380506,28.985549]
].map(([name,lat,lon])=>({name,lat,lon}))
const day=new Date(Date.now()+27*3600000).toISOString().slice(0,10)
const clock=t=>new Date(t+10800000).toISOString().slice(11,16)
const distance=(p,q)=>Math.hypot((p.lat-q[0])*111,(p.lon-q[1])*84)
console.log(day,'Europe/Istanbul')
for(const [i,j] of [[0,1],[1,0],[2,3],[4,5],[6,7]]){
 const a=locations[i],b=locations[j]
 for(const hour of ['07','17']){
  const start=Date.parse(day+'T'+hour+':00:00+03:00'),end=start+7200000
  assert(start>Date.now())
  for(const mode of ['transit','car']){
   try{
    const signal=AbortSignal.timeout(20000)
    const rows=mode==='car'?await road(a,b,start,mode,signal):await transit(a,b,start,end,signal)
    const trips=rows.filter(r=>!r.initialWait)
    for(const r of trips){
     assert(r.depart>=start&&r.depart<=end&&r.arrive>r.depart&&r.arrive-r.depart<6*3600000)
     assert(r.path.length>=2&&distance(a,r.path[0])<1&&distance(b,r.path.at(-1))<1)
     if(mode==='transit')assert(r.stops.length&&r.stops.every(l=>l.line&&l.from&&l.to&&l.time>=r.depart&&l.time<=r.arrive))
    }
    const r=trips[0]
    console.log(a.name,b.name,hour,mode,trips.length,r?clock(r.depart)+'–'+clock(r.arrive)+' '+(r.detail||r.km.toFixed(1)+'km'):'no match')
   }catch(e){
    console.error(a.name,b.name,hour,mode,e.message)
    process.exitCode=1
    if(/429|403/.test(e.message))process.exit(1)
   }
  }
  await pause(1200)
 }
}
