const box = [27.95, 40.75, 29.98, 41.62]
const inside = ({lat, lon} = {}) => Number.isFinite(lat) && Number.isFinite(lon)
  && lon >= box[0] && lat >= box[1] && lon <= box[2] && lat <= box[3]

// Space requests separately per provider. Web Locks also serialize same-origin tabs.
const queues = new Map()
function get(url, signal) {
  const host = url.host
  const request = async () => {
    signal?.throwIfAborted()
    const timeout = AbortSignal.timeout(12000)
    const stop = signal ? AbortSignal.any([signal, timeout]) : timeout
    try {
      const response = await fetch(url, {signal:stop, referrerPolicy:'strict-origin', credentials:'omit'})
      if (!response.ok) throw new Error(host + ' HTTP ' + response.status)
      return await response.json()
    } finally {
      // Hold the queue after dispatch, including failures and aborted requests.
      await new Promise(resolve => setTimeout(resolve, 1050))
    }
  }
  if (globalThis.navigator?.locks) return navigator.locks.request(host, {signal}, request)
  const next = (queues.get(host) ?? Promise.resolve()).then(request)
  queues.set(host, next.catch(() => {}))
  return next
}

export async function search(text, signal) {
  if (typeof text !== 'string' || text.trim().length < 2 || text.length > 180) return []
  const url = new URL('https://photon.komoot.io/api/')
  url.search = new URLSearchParams({q:text.trim(), bbox:box.join(','), lat:41.04, lon:29, limit:14})
  const result = await get(url, signal)
  const places = new Map()
  for (const f of result.features) {
    const [lon, lat] = f.geometry?.coordinates ?? []
    const p = f.properties
    if (!inside({lat,lon}) || !p || (p.state && !/^istanbul$/i.test(p.state.replace('İ','I')))) continue
    const street = [p.street, p.housenumber].filter(Boolean).join(' ')
    const name = [...new Set([p.name,street,p.locality,p.district,p.city].filter(Boolean))].join(', ')
    if (name && !places.has(name)) places.set(name,{lat,lon,name})
  }
  return [...places.values()].slice(0,8)
}

export async function road(from, to, start, mode, signal) {
  if (!inside(from) || !inside(to) || !Number.isSafeInteger(start) || !['car','bike','foot'].includes(mode))
    throw new RangeError('Invalid route input')
  const coords = [from,to].map(p=>p.lon.toFixed(6)+','+p.lat.toFixed(6)).join(';')
  // FOSSGIS selects the OSRM graph by endpoint, not by the profile placeholder.
  const url = new URL('https://routing.openstreetmap.de/routed-'+mode+'/route/v1/driving/'+coords)
  url.search = 'overview=full&geometries=geojson&steps=false'
  const result = await get(url, signal)
  if (result.code !== 'Ok' || result.waypoints?.some(w=>w.distance > 500)) return []
  return result.routes.flatMap(r => {
    const points = r.geometry?.coordinates
    if (!Number.isFinite(r.duration) || r.duration <= 0 || !Number.isFinite(r.distance) || r.distance <= 0 ||
        !Array.isArray(points) || points.length < 2 || !points.every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y))) return []
    return [{mode,depart:start,arrive:start+Math.round(1000*r.duration),path:points.map(([lon,lat])=>[lat,lon]),km:r.distance/1000}]
  })
}
