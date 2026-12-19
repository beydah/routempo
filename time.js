export const minute=60000
export const local=ms=>new Date(ms+180*minute).toISOString()
export const day=ms=>local(ms).slice(0,10)
export const clock=ms=>local(ms).slice(11,16)
export function windowFor({date,start,end,lo,hi},now=Date.now()){
 const time=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Date.parse(date+'T'+s+':00+03:00'):NaN
 const first=time(start)
 let last=time(end)
 if(!Number.isFinite(first+last)||day(first)!==date)throw Error('invalid')
 if(first<now)throw Error('past')
 const tomorrow=86400000
 if(last<first)last+=tomorrow
 if(last-first>360*minute)throw Error('range')
 const arrive=(value,def)=>{
   if(!value)return def
   const ts=time(value)
   return ts<first&&first-ts>12*60*minute?ts+tomorrow:ts
 }
 const from=arrive(lo,first),to=arrive(hi,Infinity)
 if(!(to>=Math.max(first,from)))throw Error('arrival')
 return {start:first,end:last,lo:Math.max(first,from),hi:to}
}