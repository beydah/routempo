import { tripPeakDemand } from './demand'
import { getLineVisual } from './line-colors'
import { consumeHereBudget, getHereApiKey } from './quota'
import { MINUTE_MS } from './time'
import type {
  JourneyLeg,
  Place,
  TransitStopLeg,
  TransitVehicleKind,
  TravelMode,
  TripCandidate,
} from './types'

const HERE_TRANSIT_URL = 'https://transit.router.hereapi.com/v8/routes'
const HERE_ROUTER_URL = 'https://router.hereapi.com/v8/routes'
const HERE_AUTOSUGGEST_URL = 'https://autosuggest.search.hereapi.com/v1/autosuggest'

// Official HERE Flexible Polyline decoding table (URL-safe Base64 subset)
const DECODING_TABLE = [
  62, -1, -1, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, -1, -1, -1, -1, -1, -1, -1,
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
  22, 23, 24, 25, -1, -1, -1, -1, 63, -1, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35,
  36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51,
]

function decodeChar(char: string): number {
  const code = char.charCodeAt(0) - 45
  if (code < 0 || code >= DECODING_TABLE.length) return -1
  return DECODING_TABLE[code]
}

/** Decode HERE Flexible Polyline into [lat, lon] coordinate pairs. */
export function decodeHerePolyline(encoded: string | undefined): [number, number][] {
  if (!encoded) return []
  const values: number[] = []
  let shift = 0
  let result = 0
  for (let i = 0; i < encoded.length; i++) {
    const val = decodeChar(encoded[i])
    if (val < 0) return []
    result |= (val & 0x1f) << shift
    if ((val & 0x20) === 0) {
      values.push(result)
      result = 0
      shift = 0
    } else {
      shift += 5
    }
  }
  if (values.length < 2) return []
  const version = values[0]
  if (version !== 1) return []
  const header = values[1]
  const precision = header & 15
  const thirdDim = (header >> 4) & 7
  const factor = Math.pow(10, precision)
  const stride = thirdDim ? 3 : 2

  const toSigned = (u: number) => (u & 1 ? ~(u >>> 1) : u >>> 1)

  const points: [number, number][] = []
  let lat = 0
  let lon = 0
  for (let i = 2; i + stride - 1 < values.length; i += stride) {
    lat += toSigned(values[i])
    lon += toSigned(values[i + 1])
    points.push([lat / factor, lon / factor])
  }
  return points
}

function mapHereVehicle(mode: string | undefined): TransitVehicleKind {
  switch ((mode || '').toLowerCase()) {
    case 'subway':
    case 'metro':
      return 'SUBWAY'
    case 'regionaltrain':
    case 'citytrain':
    case 'intercitytrain':
    case 'highspeedtrain':
    case 'rail':
      return 'RAIL'
    case 'lightrail':
    case 'tram':
    case 'monorail':
      return 'TRAM'
    case 'inclined':
    case 'aerial':
    case 'funicular':
      return 'FUNICULAR'
    case 'ferry':
      return 'FERRY'
    default:
      return 'BUS'
  }
}

export interface HereTransitRouteObject {
  id?: string
  sections?: Array<{
    type?: string
    departure?: { time?: string; place?: { name?: string; location?: { lat: number; lng: number } } }
    arrival?: { time?: string; place?: { name?: string; location?: { lat: number; lng: number } } }
    polyline?: string
    travelSummary?: { duration?: number; length?: number; baseDuration?: number }
    summary?: { duration?: number; length?: number; baseDuration?: number }
    intermediateStops?: Array<{ departure?: { place?: { name?: string } } }>
    transport?: {
      mode?: string
      name?: string
      shortName?: string
      headsign?: string
      color?: string
      textColor?: string
    }
  }>
}

/** Pure parser for HERE Public Transit v8 / Routing v8 responses (exported for unit tests). */
export function parseHereRoute(
  route: HereTransitRouteObject,
  mode: TravelMode,
  requestedDepartMs: number,
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
): TripCandidate | null {
  const sections = route.sections ?? []
  if (!sections.length) return null

  const fallbackPath: [number, number][] = [
    [from.lat, from.lon],
    [to.lat, to.lon],
  ]

  if (mode !== 'transit') {
    const s0 = sections[0]
    const sum = s0.summary ?? s0.travelSummary
    const durSec = sum?.duration ?? 0
    if (!(durSec > 0)) return null
    const baseSec = sum?.baseDuration ?? durSec
    const pts = decodeHerePolyline(s0.polyline)
    const depMs = s0.departure?.time ? Date.parse(s0.departure.time) : requestedDepartMs
    const depart = Number.isFinite(depMs) ? Math.max(requestedDepartMs, depMs) : requestedDepartMs
    const arrive = depart + durSec * 1000
    const trafficFactor =
      mode === 'car' && baseSec > 0 ? Number((durSec / baseSec).toFixed(2)) : undefined
    return {
      mode,
      source: 'here',
      estimated: false,
      realTime: mode === 'car',
      depart,
      arrive,
      freeFlowMs: mode === 'car' ? baseSec * 1000 : undefined,
      trafficFactor,
      distanceMeters: sum?.length,
      path: pts.length >= 2 ? pts : fallbackPath,
      detail: mode === 'car' ? 'HERE Traffic' : mode === 'bike' ? 'Bisiklet' : 'Yürüyüş',
    }
  }

  const legs: JourneyLeg[] = []
  const stops: TransitStopLeg[] = []
  const allPath: [number, number][] = []
  let walkSec = 0
  let totalDist = 0

  for (const sec of sections) {
    const depMs = sec.departure?.time ? Date.parse(sec.departure.time) : NaN
    const arrMs = sec.arrival?.time ? Date.parse(sec.arrival.time) : NaN
    if (!Number.isFinite(depMs) || !Number.isFinite(arrMs)) continue
    const durSec = Math.max(
      30,
      sec.travelSummary?.duration ?? sec.summary?.duration ?? Math.round((arrMs - depMs) / 1000),
    )
    const dist = sec.travelSummary?.length ?? sec.summary?.length
    if (dist) totalDist += dist
    const pts = decodeHerePolyline(sec.polyline)
    for (const p of pts) allPath.push(p)

    if (sec.type === 'transit' && sec.transport) {
      const line =
        sec.transport.shortName?.trim() ||
        sec.transport.name?.trim() ||
        sec.transport.mode ||
        'Hat'
      const vKind = mapHereVehicle(sec.transport.mode)
      const visual = getLineVisual(line, vKind, sec.transport.color, sec.transport.textColor)
      const fromName = sec.departure?.place?.name?.trim() || 'Durak'
      const toName = sec.arrival?.place?.name?.trim() || 'Durak'
      const stopCount = (sec.intermediateStops?.length ?? 0) + 1

      legs.push({
        mode: vKind,
        line,
        lineName: sec.transport.name?.trim(),
        color: visual.bg,
        textColor: visual.fg,
        headsign: sec.transport.headsign?.trim(),
        from: fromName,
        to: toName,
        start: depMs,
        end: arrMs,
        duration: durSec,
        distanceMeters: dist,
        stopCount,
        realTime: true,
        path: pts.length >= 2 ? pts : undefined,
      })

      stops.push({
        mode: vKind,
        line,
        lineName: sec.transport.name?.trim(),
        color: visual.bg,
        textColor: visual.fg,
        headsign: sec.transport.headsign?.trim(),
        from: fromName,
        to: toName,
        time: depMs,
        arrival: arrMs,
        stopCount,
        realTime: true,
      })
    } else {
      walkSec += durSec
      legs.push({
        mode: stops.length ? 'TRANSFER' : 'WALK',
        line: 'WALK',
        from: sec.departure?.place?.name?.trim() || (stops.length ? stops.at(-1)!.to : 'START'),
        to: sec.arrival?.place?.name?.trim() || 'END',
        start: depMs,
        end: arrMs,
        duration: durSec,
        distanceMeters: dist,
        realTime: false,
        path: pts.length >= 2 ? pts : undefined,
      })
    }
  }

  if (!stops.length || !legs.length) return null
  const actualDepart = Math.max(requestedDepartMs, legs[0].start)
  const actualArrive = legs.at(-1)!.end
  if (actualArrive <= actualDepart) return null

  let activeMs = 0
  for (const l of legs) activeMs += l.duration * 1000
  const wait = Math.max(0, Math.round((actualArrive - actualDepart - activeMs) / MINUTE_MS))

  return {
    mode: 'transit',
    source: 'here',
    estimated: false,
    realTime: true,
    depart: actualDepart,
    arrive: actualArrive,
    distanceMeters: totalDist || undefined,
    path: allPath.length >= 2 ? allPath : fallbackPath,
    legs,
    stops,
    transfers: Math.max(0, stops.length - 1),
    walk: Math.round(walkSec / 60),
    wait,
    detail: stops.map((s) => s.line).join(' → '),
    demandRank: tripPeakDemand(stops),
  }
}

function sampleSlots(start: number, end: number, maxSlots: number): number[] {
  const spanMin = Math.max(0, Math.round((end - start) / MINUTE_MS))
  if (spanMin <= 15 || maxSlots <= 1) return [start]
  const count = Math.min(maxSlots, spanMin <= 60 ? 2 : 3)
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    const t =
      i === count - 1
        ? end
        : start + Math.round(((end - start) * i) / (count - 1) / (5 * MINUTE_MS)) * 5 * MINUTE_MS
    if (!out.includes(t)) out.push(t)
  }
  return out
}

export async function queryHereTransit(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  start: number,
  end: number,
  lang: 'tr' | 'en' = 'tr',
  signal?: AbortSignal,
): Promise<{ trips: TripCandidate[]; quotaExhausted: boolean }> {
  const apiKey = getHereApiKey()
  if (!apiKey) return { trips: [], quotaExhausted: false }

  const slots = sampleSlots(start, end, 3)
  const trips: TripCandidate[] = []
  let quotaExhausted = false

  for (const depMs of slots) {
    if (!consumeHereBudget(1)) {
      quotaExhausted = true
      break
    }
    const url = new URL(HERE_TRANSIT_URL)
    url.searchParams.set('origin', `${from.lat},${from.lon}`)
    url.searchParams.set('destination', `${to.lat},${to.lon}`)
    url.searchParams.set('departureTime', new Date(depMs).toISOString())
    url.searchParams.set('alternatives', '3')
    url.searchParams.set('return', 'polyline,intermediate,travelSummary')
    url.searchParams.set('lang', lang === 'en' ? 'en-US' : 'tr-TR')
    url.searchParams.set('apiKey', apiKey)

    const res = await fetch(url, { signal, cache: 'no-store' })
    if (!res.ok) continue
    const data = (await res.json()) as { routes?: HereTransitRouteObject[] }
    for (const r of data.routes ?? []) {
      const parsed = parseHereRoute(r, 'transit', depMs, from, to)
      if (parsed) trips.push(parsed)
    }
  }

  return { trips, quotaExhausted }
}

export async function queryHereRoad(
  mode: 'car' | 'bike' | 'foot',
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  start: number,
  end: number,
  lang: 'tr' | 'en' = 'tr',
  signal?: AbortSignal,
): Promise<{ trips: TripCandidate[]; quotaExhausted: boolean }> {
  const apiKey = getHereApiKey()
  if (!apiKey) return { trips: [], quotaExhausted: false }

  const transportMode = mode === 'car' ? 'car' : mode === 'bike' ? 'bicycle' : 'pedestrian'
  const slots = mode === 'car' ? sampleSlots(start, end, 2) : [start]
  const trips: TripCandidate[] = []
  let quotaExhausted = false

  for (const depMs of slots) {
    if (!consumeHereBudget(1)) {
      quotaExhausted = true
      break
    }
    const url = new URL(HERE_ROUTER_URL)
    url.searchParams.set('transportMode', transportMode)
    url.searchParams.set('origin', `${from.lat},${from.lon}`)
    url.searchParams.set('destination', `${to.lat},${to.lon}`)
    url.searchParams.set('departureTime', new Date(Math.max(depMs, Date.now() + 60_000)).toISOString())
    url.searchParams.set('return', 'polyline,summary')
    url.searchParams.set('lang', lang === 'en' ? 'en-US' : 'tr-TR')
    url.searchParams.set('apiKey', apiKey)

    const res = await fetch(url, { signal, cache: 'no-store' })
    if (!res.ok) continue
    const data = (await res.json()) as { routes?: HereTransitRouteObject[] }
    if (data.routes?.[0]) {
      const parsed = parseHereRoute(data.routes[0], mode, depMs, from, to)
      if (parsed) trips.push(parsed)
    }
  }

  return { trips, quotaExhausted }
}

export async function searchHerePlaces(
  query: string,
  lang: 'tr' | 'en' = 'tr',
  signal?: AbortSignal,
): Promise<Place[]> {
  const apiKey = getHereApiKey()
  if (!apiKey || !consumeHereBudget(1)) return []

  const url = new URL(HERE_AUTOSUGGEST_URL)
  url.searchParams.set('at', '41.015,28.979')
  url.searchParams.set('in', 'bbox:27.95,40.75,29.98,41.62')
  url.searchParams.set('q', query)
  url.searchParams.set('lang', lang === 'en' ? 'en-US' : 'tr-TR')
  url.searchParams.set('limit', '6')
  url.searchParams.set('apiKey', apiKey)

  const res = await fetch(url, { signal, cache: 'no-store' })
  if (!res.ok) return []
  const data = (await res.json()) as {
    items?: Array<{
      title?: string
      address?: { label?: string; district?: string; city?: string }
      position?: { lat?: number; lng?: number }
    }>
  }

  return (data.items ?? [])
    .filter((i) => Number.isFinite(i.position?.lat) && Number.isFinite(i.position?.lng))
    .map((i) => {
      const short = i.title?.trim() || query
      const subtitle =
        i.address?.label?.replace(/,?\s*T[üu]rkiye$/i, '') ||
        [i.address?.district, i.address?.city || 'İstanbul'].filter(Boolean).join(', ')
      return {
        name: subtitle.includes(short) ? subtitle : `${short}, ${subtitle}`,
        short,
        subtitle,
        lat: i.position!.lat!,
        lon: i.position!.lng!,
        source: 'here' as const,
      }
    })
}
