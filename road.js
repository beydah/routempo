const box = [27.95, 40.75, 29.98, 41.62]
const inside = p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon)
  && p.lon >= box[0] && p.lat >= box[1] && p.lon <= box[2] && p.lat <= box[3]

// Space consecutive requests per provider without adding a trailing delay on the first call.
const queues = new Map()
const lastDispatch = new Map()
const MIN_GAP_MS = 1050
export function requestJSON(url, signal) {
  const host = url.host
  const request = async () => {
    signal?.throwIfAborted()
    const waitMs = MIN_GAP_MS - (Date.now() - (lastDispatch.get(host) ?? 0))
    if (waitMs > 0) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, waitMs)
        signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, {once: true})
      })
    }
    signal?.throwIfAborted()
    lastDispatch.set(host, Date.now())
    const timeout = AbortSignal.timeout(12000)
    const stop = signal ? AbortSignal.any([signal, timeout]) : timeout
    const response = await fetch(url, {signal:stop, referrerPolicy:'strict-origin', credentials:'omit'})
    if (!response.ok) {
      if (response.status === 400 && host === 'routing.openstreetmap.de') {
        const error = await response.json().catch(()=>null)
        if (['NoRoute','NoSegment'].includes(error?.code)) return error
      }
      throw Object.assign(new Error(host + ' HTTP ' + response.status),{status:response.status})
    }
    return await response.json()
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
  let issue
  try {
    const results = photon(await requestJSON(url,signal))
    if (results.length) return results
  } catch (e) {
    if (signal?.aborted || e.name==='AbortError') throw e
    issue=e
  }
  const backup = new URL('https://api.transitous.org/api/v1/geocode')
  backup.search = new URLSearchParams({text:text.trim(), lat:41.04, lon:29})
  const data = await requestJSON(backup,signal)
  if (!Array.isArray(data)) throw Error('Transitous: invalid geocode response')
  const options = []
  for (const item of data) {
    if (!inside(item) || typeof item.name!=='string' || !item.name.trim() || item.country!=='TR') continue
    const areas = Array.isArray(item.areas) ? item.areas : []
    const city = areas.find(a=>a?.adminLevel===4)?.name
    if (city && !/^istanbul$/i.test(String(city).replace('İ','I'))) continue
    const name = [item.name,...areas.filter(a=>a?.adminLevel>4).map(a=>a.name)].filter(Boolean).join(', ')
    if (!options.some(p=>p.name===name)) options.push({name,lat:item.lat,lon:item.lon})
  }
  if (!options.length && issue) throw issue
  return options.slice(0,8)
}

function photon(result) {
  if (!Array.isArray(result?.features)) throw Error('Photon: invalid response')
  const places = new Map()
  for (const f of result.features) {
    if (!Array.isArray(f?.geometry?.coordinates)) continue
    const [lon, lat] = f.geometry.coordinates
    const p = f.properties
    if (!inside({lat,lon}) || !p || (p.state && !/^istanbul$/i.test(String(p.state).replace('İ','I')))) continue
    const street = [p.street, p.housenumber].filter(Boolean).join(' ')
    const name = [...new Set([p.name,street,p.locality,p.district,p.city].filter(Boolean))].join(', ')
    if (name && !places.has(name)) places.set(name,{lat,lon,name})
  }
  return [...places.values()].slice(0,8)
}

export async function road(from, to, start, mode, signal) {
  if (!inside(from) || !inside(to) || start<0 || start>8.64e15 || !Number.isSafeInteger(start) || !['car','bike','foot'].includes(mode))
    throw new RangeError('Invalid route input')
  const coords = [from,to].map(p=>p.lon.toFixed(6)+','+p.lat.toFixed(6)).join(';')
  // FOSSGIS selects the OSRM graph by endpoint, not by the profile placeholder.
  const url = new URL('https://routing.openstreetmap.de/routed-'+mode+'/route/v1/driving/'+coords)
  url.search = 'overview=full&geometries=geojson&steps=false'
  const result = await requestJSON(url, signal)
  if (['NoRoute','NoSegment'].includes(result?.code)) return []
  if (result?.code!=='Ok'||!Array.isArray(result.routes)) throw Error('OSRM: invalid response')
  if (result.waypoints?.some(w=>w.distance>500)) return []
  return result.routes.flatMap(r => {
    const points = r?.geometry?.coordinates
    if (!Number.isFinite(r?.duration) || r.duration <= 0 || !Number.isFinite(r.distance) || r.distance <= 0 ||
        !Array.isArray(points) || points.length < 2 || !points.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90)) return []
    return [{mode,depart:start,arrive:start+Math.round(1000*r.duration),path:points.map(([lon,lat])=>[lat,lon]),km:r.distance/1000}]
  })
}
