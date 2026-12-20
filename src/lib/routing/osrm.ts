import { expandRoadWindow } from './history'
import type { TripCandidate } from './types'

const ENDPOINTS: Record<'car' | 'bike' | 'foot', string> = {
  car: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
  bike: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving',
  foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving',
}

export async function queryOsrmRoad(
  mode: 'car' | 'bike' | 'foot',
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  start: number,
  end: number,
  signal?: AbortSignal,
): Promise<TripCandidate[]> {
  const base = ENDPOINTS[mode]
  const coords = `${from.lon},${from.lat};${to.lon},${to.lat}`
  const url = `${base}/${coords}?overview=full&geometries=geojson`

  const res = await fetch(url, {
    headers: { 'User-Agent': 'Routempo/2.0 (https://routempo.beydahsaglam.com)' },
    signal,
    cache: 'no-store',
  })
  if (!res.ok) return []

  const data = (await res.json()) as {
    routes?: Array<{
      duration?: number
      distance?: number
      geometry?: { coordinates?: [number, number][] }
    }>
  }

  const route = data.routes?.[0]
  if (!route || !(route.duration && route.duration > 0)) return []

  const durMs = Math.round(route.duration * 1000)
  const path: [number, number][] = (route.geometry?.coordinates ?? []).map(([lon, lat]) => [
    lat,
    lon,
  ])

  const baseTrip: TripCandidate = {
    mode,
    source: 'osrm',
    estimated: true,
    depart: start,
    arrive: start + durMs,
    distanceMeters: route.distance ? Math.round(route.distance) : undefined,
    path: path.length >= 2 ? path : [[from.lat, from.lon], [to.lat, to.lon]],
    detail: mode === 'car' ? 'OSRM + İBB trafik' : mode === 'bike' ? 'Bisiklet' : 'Yürüyüş',
  }

  if (mode === 'car') {
    return expandRoadWindow(baseTrip, start, end, 15)
  }
  return [baseTrip]
}
