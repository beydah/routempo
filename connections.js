// Partial, directed station index. Public stop facts only. Not timetable data.
// https://iett.istanbul/RouteDetail?hkod=TM13 (return, regular service)
// https://iett.istanbul/RouteDetail?hkod=55T (outbound)
const station=(id,name,lat,lon)=>({id,name,lat,lon})
const cross=station('120772','Hz. Halit Bulvarı',41.047252,28.930616)
const lines=[
 ['TM13',station('108731','Gaziosmanpaşa Dörtyol',41.059737,28.927861),cross],
 ['55T',station('309161','Gaziosmanpaşa',41.057312,28.915323),station('121532','Argaç Sokak',41.052148,28.925555),cross,station('181841','Taksim Tünel',41.037823,28.985325)]
]
// The 500 m straight-line radius is for discovery only, never for walk estimates.
const nearby=(a,b)=>Math.hypot((a.lat-b.lat)*111000,(a.lon-b.lon)*84000)<500
export function connections(from,to,max=3){
 const edges=[]
 for(const [line,...stops] of lines)for(const [i,a] of stops.entries())
  for(const b of stops.slice(i+1))edges.push({line,a,b})
 const result=[]
 for(const e of edges.filter(e=>nearby(from,e.a))){
  if(max>=1&&nearby(e.b,to))result.push([e])
  if(max>=2)for(const next of edges)
   if(next.line!==e.line&&next.a===e.b&&nearby(next.b,to))result.push([e,next])
 }
 return result.sort((a,b)=>a.length-b.length)[0]
}