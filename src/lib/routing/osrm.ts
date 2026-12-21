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
  // Request up to 3 alternative paths for bike & foot so Open-Meteo can surface the flattest route!
  const alts = mode === 'car' ? 'false' : '3'
  const url = `${base}/${coords}?overview=full&geometries=geojson&alternatives=${alts}`

  const res = await fetch(url, {
    headers: { 'User-Agent': 'Routempo/3.0 (https://routempo.beydahsaglam.com)' },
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

  const routes = (data.routes ?? []).filter((r) => r.duration && r.duration > 0)
  if (!routes.length) return []

  if (mode === 'car') {
    const route = routes[0]
    const durMs = Math.round(route.duration! * 1000)
    const path: [number, number][] = (route.geometry?.coordinates ?? []).map(([lon, lat]) => [
      lat,
      lon,
    ])
    const baseTrip: TripCandidate = {
      mode: 'car',
      source: 'osrm',
      estimated: true,
      depart: start,
      arrive: start + durMs,
      distanceMeters: route.distance ? Math.round(route.distance) : undefined,
      path: path.length >= 2 ? path : [[from.lat, from.lon], [to.lat, to.lon]],
      detail: 'Araç',
    }
    return expandRoadWindow(baseTrip, start, end, 15)
  }

  // Return up to 3 alternative cycling or walking routes so hill/elevation optimizer can rank them
  return routes.slice(0, 3).map((route, idx) => {
    const durMs = Math.round(route.duration! * 1000)
    const path: [number, number][] = (route.geometry?.coordinates ?? []).map(([lon, lat]) => [
      lat,
      lon,
    ])
    return {
      id: `${mode}-alt-${idx}`,
      mode,
      source: 'osrm',
      estimated: true,
      depart: start,
      arrive: start + durMs,
      distanceMeters: route.distance ? Math.round(route.distance) : undefined,
      path: path.length >= 2 ? path : [[from.lat, from.lon], [to.lat, to.lon]],
      detail:
        mode === 'bike'
          ? idx === 0
            ? 'Bisiklet · Ana rota'
            : `Bisiklet · Alternatif ${idx}`
          : idx === 0
            ? 'Yürüyüş · Ana rota'
            : `Yürüyüş · Alternatif ${idx}`,
    }
  })
}
