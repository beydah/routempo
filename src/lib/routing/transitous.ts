import { getLineVisual } from './line-colors'
import { tripPeakDemand } from './demand'
import { MINUTE_MS } from './time'
import type { JourneyLeg, Place, TransitStopLeg, TransitVehicleKind, TripCandidate } from './types'

const TRANSITOUS_BASE = 'https://api.transitous.org'
const PHOTON_BASE = 'https://photon.komoot.io/api'
const USER_AGENT = 'Routempo/2.0 (https://routempo.beydahsaglam.com)'

const ISTANBUL_BBOX = { minLat: 40.75, maxLat: 41.62, minLon: 27.95, maxLon: 29.98 }
const ISTANBUL_CENTER = { lat: 41.015, lon: 28.979 }

function inIstanbul(lat: number, lon: number): boolean {
  return (
    lat >= ISTANBUL_BBOX.minLat &&
    lat <= ISTANBUL_BBOX.maxLat &&
    lon >= ISTANBUL_BBOX.minLon &&
    lon <= ISTANBUL_BBOX.maxLon
  )
}

function decodePolylinePrecision(encoded: string | undefined, precision = 1e6): [number, number][] {
  if (!encoded) return []
  const points: [number, number][] = []
  let i = 0
  let lat = 0
  let lon = 0
  while (i < encoded.length) {
    let b = 0
    let shift = 0
    let res = 0
    do {
      b = encoded.charCodeAt(i++) - 63
      res |= (b & 31) << shift
      shift += 5
    } while (b >= 32 && i < encoded.length)
    lat += res & 1 ? ~(res >> 1) : res >> 1

    shift = 0
    res = 0
    do {
      b = encoded.charCodeAt(i++) - 63
      res |= (b & 31) << shift
      shift += 5
    } while (b >= 32 && i < encoded.length)
    lon += res & 1 ? ~(res >> 1) : res >> 1
    points.push([lat / precision, lon / precision])
  }
  return points
}

function normalizeMode(raw: string | undefined): TransitVehicleKind {
  switch ((raw || '').toUpperCase()) {
    case 'SUBWAY':
    case 'METRO':
      return 'SUBWAY'
    case 'RAIL':
    case 'REGIONAL_RAIL':
    case 'SUBURBAN':
      return 'RAIL'
    case 'TRAM':
      return 'TRAM'
    case 'FERRY':
      return 'FERRY'
    case 'FUNICULAR':
      return 'FUNICULAR'
    case 'WALK':
    case 'FOOT':
      return 'WALK'
    default:
      return 'BUS'
  }
}

export async function searchFreePlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const results: Place[] = []
  const seen = new Set<string>()
  const push = (p: Place) => {
    const key = `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`
    if (seen.has(key) || !inIstanbul(p.lat, p.lon)) return
    seen.add(key)
    results.push(p)
  }

  try {
    const url = new URL(PHOTON_BASE)
    url.searchParams.set('q', query)
    url.searchParams.set('lat', String(ISTANBUL_CENTER.lat))
    url.searchParams.set('lon', String(ISTANBUL_CENTER.lon))
    url.searchParams.set('bbox', '27.95,40.75,29.98,41.62')
    url.searchParams.set('limit', '6')

    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal,
      cache: 'no-store',
    })
    if (res.ok) {
      const json = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] }
          properties?: { name?: string; street?: string; district?: string; city?: string }
        }>
      }
      for (const f of json.features ?? []) {
        const coords = f.geometry?.coordinates
        if (!coords || coords.length < 2) continue
        const [lon, lat] = coords
        const props = f.properties ?? {}
        const short = props.name || props.street || query
        const sub = [props.district, props.city || 'İstanbul'].filter(Boolean).join(', ')
        push({
          name: sub ? `${short}, ${sub}` : short,
          short,
          subtitle: sub || 'İstanbul',
          lat,
          lon,
          source: 'photon',
        })
      }
    }
  } catch {
    // Fallback to Transitous geocode below
  }

  if (results.length < 3) {
    try {
      const url = new URL(`${TRANSITOUS_BASE}/api/v1/geocode`)
      url.searchParams.set('text', query)
      url.searchParams.set('place', `${ISTANBUL_CENTER.lat},${ISTANBUL_CENTER.lon}`)
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal,
        cache: 'no-store',
      })
      if (res.ok) {
        const arr = (await res.json()) as Array<{
          name?: string
          lat?: number
          lon?: number
          areas?: Array<{ name?: string }>
        }>
        for (const item of Array.isArray(arr) ? arr.slice(0, 6) : []) {
          if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue
          const short = item.name?.trim() || query
          const area = item.areas?.[0]?.name || 'İstanbul'
          push({
            name: `${short}, ${area}`,
            short,
            subtitle: area,
            lat: item.lat!,
            lon: item.lon!,
            source: 'transitous',
          })
        }
      }
    } catch {
      // Ignore network hiccup
    }
  }

  return results.slice(0, 6)
}

interface TransitousLeg {
  mode?: string
  routeShortName?: string
  headsign?: string
  routeColor?: string
  routeTextColor?: string
  from?: { name?: string; lat?: number; lon?: number }
  to?: { name?: string; lat?: number; lon?: number }
  startTime?: string
  endTime?: string
  duration?: number
  distance?: number
  realTime?: boolean
  intermediateStops?: unknown[]
  legGeometry?: { points?: string; precision?: number }
}

interface TransitousItinerary {
  startTime?: string
  endTime?: string
  transfers?: number
  legs?: TransitousLeg[]
}

export async function queryTransitous(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  start: number,
  end: number,
  signal?: AbortSignal,
): Promise<TripCandidate[]> {
  const url = new URL(`${TRANSITOUS_BASE}/api/v5/plan`)
  url.searchParams.set('fromPlace', `${from.lat},${from.lon}`)
  url.searchParams.set('toPlace', `${to.lat},${to.lon}`)
  url.searchParams.set('time', new Date(start).toISOString())
  url.searchParams.set('timetableView', 'true')
  url.searchParams.set('numItineraries', '8')
  url.searchParams.set('searchWindow', String(Math.max(3600, Math.round((end - start) / 1000) + 1800)))

  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal,
    cache: 'no-store',
  })
  if (!res.ok) return []
  const data = (await res.json()) as { itineraries?: TransitousItinerary[] }
  const out: TripCandidate[] = []

  for (const it of data.itineraries ?? []) {
    const depart = it.startTime ? Date.parse(it.startTime) : NaN
    const arrive = it.endTime ? Date.parse(it.endTime) : NaN
    if (!Number.isFinite(depart) || !Number.isFinite(arrive) || arrive <= depart) continue
    if (depart < start - 60_000 || depart > end) continue

    const legs: JourneyLeg[] = []
    const stops: TransitStopLeg[] = []
    const path: [number, number][] = []
    let walkSec = 0

    for (const leg of it.legs ?? []) {
      const mode = normalizeMode(leg.mode)
      const prec = leg.legGeometry?.precision === 5 ? 1e5 : 1e6
      const pts = decodePolylinePrecision(leg.legGeometry?.points, prec)
      for (const pt of pts) path.push(pt)

      const lStart = leg.startTime ? Date.parse(leg.startTime) : depart
      const lEnd = leg.endTime ? Date.parse(leg.endTime) : arrive
      const dur = leg.duration ?? Math.max(60, Math.round((lEnd - lStart) / 1000))

      if (mode === 'WALK') {
        walkSec += dur
        legs.push({
          mode: stops.length ? 'TRANSFER' : 'WALK',
          line: 'WALK',
          from: leg.from?.name || 'START',
          to: leg.to?.name || 'END',
          start: lStart,
          end: lEnd,
          duration: dur,
          distanceMeters: leg.distance ? Math.round(leg.distance) : undefined,
          realTime: false,
          path: pts.length >= 2 ? pts : undefined,
        })
      } else {
        const line = leg.routeShortName?.trim() || mode
        const rawColor = leg.routeColor ? `#${leg.routeColor.replace(/^#/, '')}` : undefined
        const rawText = leg.routeTextColor ? `#${leg.routeTextColor.replace(/^#/, '')}` : undefined
        const visual = getLineVisual(line, mode, rawColor, rawText)
        const stopCount = (leg.intermediateStops?.length ?? 0) + 1

        legs.push({
          mode,
          line,
          color: visual.bg,
          textColor: visual.fg,
          headsign: leg.headsign?.trim(),
          from: leg.from?.name || 'Durak',
          to: leg.to?.name || 'Durak',
          start: lStart,
          end: lEnd,
          duration: dur,
          stopCount,
          realTime: Boolean(leg.realTime),
          path: pts.length >= 2 ? pts : undefined,
        })

        stops.push({
          mode,
          line,
          color: visual.bg,
          textColor: visual.fg,
          headsign: leg.headsign?.trim(),
          from: leg.from?.name || 'Durak',
          to: leg.to?.name || 'Durak',
          time: lStart,
          arrival: lEnd,
          stopCount,
          realTime: Boolean(leg.realTime),
        })
      }
    }

    if (!stops.length) continue
    let activeMs = 0
    for (const l of legs) activeMs += l.duration * 1000
    const wait = Math.max(0, Math.round((arrive - depart - activeMs) / MINUTE_MS))

    out.push({
      mode: 'transit',
      source: 'transitous',
      estimated: false,
      realTime: stops.some((s) => s.realTime),
      depart: Math.max(start, depart),
      arrive,
      path: path.length >= 2 ? path : [[from.lat, from.lon], [to.lat, to.lon]],
      legs,
      stops,
      transfers: Math.max(0, stops.length - 1),
      walk: Math.round(walkSec / 60),
      wait,
      detail: stops.map((s) => s.line).join(' → '),
      demandRank: tripPeakDemand(stops),
    })
  }

  return out
}
