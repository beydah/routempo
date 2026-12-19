import {requestJSON} from "./road.js";
/** Browser adapter for MOTIS v1. One window query, no polling or persisted responses. */
function decode({points, precision = 7} = {}) {
  if (!points || !Number.isInteger(precision) || precision < 0 || precision > 7) return [];
  const path = [], scale = 10 ** precision;
  let offset = 0, lat = 0, lon = 0;
  function delta() {
    let value = 0, shift = 0;
    for (;;) {
      if (offset >= points.length || shift > 35) throw new Error("Invalid polyline");
      const byte = points.charCodeAt(offset++) - 63;
      if (byte < 0 || byte > 63) throw new Error("Invalid polyline");
      value += (byte & 31) * 2 ** shift;
      if (byte < 32) return value % 2 ? -(value + 1) / 2 : value / 2;
      shift += 5;
    }
  }
  while (offset < points.length) {
    lat += delta();
    lon += delta();
    if (Math.abs(lat / scale) > 90 || Math.abs(lon / scale) > 180) throw new Error("Invalid coordinates");
    path.push([lat / scale, lon / scale]);
  }
  return path;
}

export function parsePlan(payload, start, end) {
  if (!Array.isArray(payload?.itineraries)) throw new Error("Transitous: invalid response");
  const routes = [];
  for (const trip of payload.itineraries) {
    if (!trip || trip.cancelled) continue;
    const depart = Date.parse(trip.startTime), arrive = Date.parse(trip.endTime);
    const legs = trip.legs;
    if (!(depart >= start && depart <= end && arrive > depart) ||
        !Array.isArray(legs) || legs.some(l => !l || l.cancelled || typeof l.mode !== "string" || !l.mode || !Number.isFinite(l.duration) || l.duration < 0)) continue;
    const rides = legs.filter(l => l.mode !== "WALK" && l.mode !== "TRANSFER");
    if (!rides.length) continue;
    let path;
    try { path = legs.flatMap(l => decode(l.legGeometry)); }
    catch { continue; }
    if (path.length < 2) continue;
    const walking = legs.filter(l => l.mode === "WALK").reduce((s,l) => s + l.duration, 0);
    const moving = legs.reduce((s,l) => s + l.duration, 0);
    const segments=legs.map(l=>({
      mode:l.mode, line:l.routeShortName || l.displayName || l.routeLongName || l.mode,
      from:l.from?.name, to:l.to?.name, headsign:l.headsign,
      start:Date.parse(l.startTime), end:Date.parse(l.endTime),
      duration:l.duration, distance:l.distance, realTime:l.realTime===true
    }));
    routes.push({
      legs:segments,
      depart, arrive, mode: "transit", path,
      transfers: Number.isInteger(trip.transfers) && trip.transfers>=0 ? trip.transfers : Math.max(0, rides.length - 1),
      walk: Math.ceil(walking / 60),
      wait: Math.max(0, Math.round(((arrive - depart) / 1000 - moving) / 60)),
      detail: rides.map(l => l.routeShortName || l.displayName || l.routeLongName || l.mode).join(" → "),
      stops: rides.map(l => ({mode:l.mode, arrival:Date.parse(l.endTime), headsign:l.headsign, line:l.routeShortName || l.displayName || l.routeLongName || l.mode, from:l.from?.name, to:l.to?.name, time:Date.parse(l.startTime)}))
    });
  }
  // Starting immediately may require waiting for the first available service.
  const first = routes.reduce((best,r) => !best || r.arrive < best.arrive ||
    (r.arrive === best.arrive && r.depart < best.depart) ? r : best, null);
  if (first && first.depart > start) {
    const initialWait = Math.round((first.depart - start) / 60000);
    routes.unshift({...first, depart:start, initialWait, wait:first.wait + initialWait});
  }
  return routes;
}

export async function transit(from, to, start, end, signal) {
  if (!(Number.isSafeInteger(start) && start>=0 && Number.isSafeInteger(end) && end<=8.64e15 && end >= start && end-start <= 86400000))
    throw new RangeError("Invalid departure window");
  for (const p of [from,to]) if (!Number.isFinite(p?.lat) || !Number.isFinite(p.lon) ||
    Math.abs(p.lat)>90 || Math.abs(p.lon)>180) throw new RangeError("Invalid coordinates");
  const params = new URLSearchParams({
    fromPlace: from.lat + "," + from.lon, toPlace: to.lat + "," + to.lon,
    time: new Date(start).toISOString(), searchWindow: String(Math.max(60, Math.ceil((end-start)/1000))),
    numItineraries:"8"
  });
  const url=new URL("https://api.transitous.org/api/v1/plan?" + params);
  return parsePlan(await requestJSON(url,signal), start, end);
}
