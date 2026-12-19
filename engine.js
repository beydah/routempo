const minute = 60_000;
const timestamp = n => Number.isSafeInteger(n) && n >= 0 && n <= 8.64e15;
const duration = c => c.arrive - c.depart;
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const order = (a,b) => a.arrive - b.arrive || duration(a) - duration(b)
  || compare(a.mode,b.mode) || compare(String(a.id ?? ''),String(b.id ?? ''))
  || compare(a.detail ?? '',b.detail ?? '') || compare(a.walk ?? Infinity,b.walk ?? Infinity)
  || compare(JSON.stringify(a.stops),JSON.stringify(b.stops));

export function validateWindow(start,end,now=Date.now()) {
  if (![start,end,now].every(timestamp) || start < now || end < start) {
    throw new RangeError('Invalid departure window');
  }
}

function valid(c,start) {
  return c && timestamp(c.depart) && timestamp(c.arrive) && c.depart >= start
    && c.arrive > c.depart && ['car','bike','foot','transit'].includes(c.mode);
}

// Departure, vehicle and walk limits are hard constraints. Only arrival can miss.
export function filterTrips(rows,{start,end,lo=start,hi=Infinity,vehicles=Infinity,walk=Infinity}) {
  validateWindow(start,end,0);
  if (!timestamp(lo) || !(hi===Infinity || timestamp(hi)) || lo>hi ||
      !(vehicles===Infinity || Number.isSafeInteger(vehicles) && vehicles>=1) ||
      !(walk===Infinity || Number.isFinite(walk) && walk>=0)) {
    throw new RangeError('Invalid trip constraints');
  }
  const matches=[], near=[], seen=new Set();
  const deviation=c=>Math.max(0,lo-c.arrive,c.arrive-hi);
  for (let c of rows) {
    if (!valid(c,start) || c.depart>end) continue;
    if (c.mode==='transit') {
      const count=Array.isArray(c.stops)?c.stops.length:0;
      if (!count || count>vehicles || !Number.isFinite(c.walk) || c.walk<0 || c.walk>walk) continue;
    } else if (c.arrive<lo) {
      // OSRM returns a time-independent estimate. Shift both timestamps equally.
      const shift=Math.min(end-c.depart,lo-c.arrive);
      if (shift) c={...c,depart:c.depart+shift,arrive:c.arrive+shift};
    }
    const key=JSON.stringify([c.mode,c.depart,c.arrive,c.id,c.detail,c.stops,c.walk]);
    if (seen.has(key)) continue;
    seen.add(key);
    (deviation(c)===0?matches:near).push(c);
  }
  matches.sort(order);
  near.sort((a,b)=>deviation(a)-deviation(b)||order(a,b));
  return {matches,near:near.slice(0,3)};
}

// All absolute times are milliseconds since epoch. The caller resolves local dates.
export function optimize(candidates, earliest) {
  if (!timestamp(earliest)) throw new RangeError('Invalid earliest departure');
  const rows = candidates.filter(c => valid(c,earliest)).sort(order);
  const baseline = rows.find(c => c.depart === earliest) ?? null;
  // Arrival is ascending, so only strict improvements in duration survive.
  const frontier = [];
  for (const c of rows) {
    if (!frontier.length || duration(c) < duration(frontier.at(-1))) frontier.push(c);
  }
  const first = frontier[0] ?? null;
  const shortest = frontier.at(-1) ?? null;
  let balanced = null;
  let best = Infinity;
  // Normalize against all eligible options. A dominated option can never win.
  const maxDuration=rows.reduce((max,c)=>Math.max(max,duration(c)),0);
  for (const c of frontier) {
    const arrivalScore = (c.arrive-first.arrive) / Math.max(1,rows.at(-1).arrive-first.arrive);
    const durationScore = (duration(c)-duration(shortest)) / Math.max(1,maxDuration-duration(shortest));
    const score = 0.5 * arrivalScore + 0.5 * durationScore;
    if (score < best) {
      balanced = c;
      best = score;
    }
  }
  return {baseline,earliest:first,shortest,balanced,frontier};
}

// One query = one provider request. Never retry automatically on quota errors.
export async function sample({start,end,query,budget=8,coarse=30,resolution=5,now=Date.now(),signal}) {
  validateWindow(start,end,now);
  if (![budget,coarse,resolution].every(Number.isSafeInteger) || budget < 0 || resolution < 1 || coarse < resolution) {
    throw new RangeError('Invalid sampling parameters');
  }
  const seen = new Set();
  const candidates = [];
  async function ask(time) {
    signal?.throwIfAborted();
    seen.add(time);
    const batch = await query(time,signal);
    signal?.throwIfAborted();
    for (const c of batch) if (valid(c,time) && c.depart <= end) candidates.push(c);
  }
  // Spread coarse requests across the full window, reserving room for refinement.
  const count = Math.min(Math.ceil((end-start)/(coarse*minute))+1,Math.max(2,Math.ceil(budget*0.65)));
  for (let i=0; i<count && seen.size<budget; i++) {
    const time = i === count-1 ? end : start + Math.floor((end-start)*i/(count-1)/minute)*minute;
    if (!seen.has(time)) await ask(time);
  }
  while (seen.size < budget) {
    const {balanced,shortest,earliest} = optimize(candidates,start);
    const targets = [balanced,shortest,earliest].filter(Boolean).map(c=>c.depart);
    const times = [...seen].sort((a,b)=>a-b);
    const gaps = [];
    for (let i=1; i<times.length; i++) {
      const left = times[i-1], right = times[i];
      if (right-left < 2*resolution*minute) continue;
      const mid = left + Math.floor((right-left)/2/minute)*minute;
      const distance = targets.length ? Math.min(...targets.map(t=>Math.abs(t-mid))) : 0;
      gaps.push({mid,distance,width:right-left});
    }
    if (!gaps.length) break;
    gaps.sort((a,b)=>a.distance-b.distance || b.width-a.width || a.mid-b.mid);
    await ask(gaps[0].mid);
  }
  return {candidates,requests:seen.size,exhausted:seen.size===budget};
}
