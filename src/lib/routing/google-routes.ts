import { tripPeakDemand } from './demand'
import { getLineVisual } from './line-colors'
import { consumeGoogleBudget, getGoogleApiKey } from './quota'
import { MINUTE_MS } from './time'
import type {
  JourneyLeg,
  Place,
  TransitStopLeg,
  TransitSubMode,
  TransitVehicleKind,
  TravelMode,
  TripCandidate,
} from './types'

const ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes'
const PLACES_URL = 'https://places.googleapis.com/v1/places:searchText'

const TRANSIT_FIELD_MASK = [
  'routes.duration',
  'routes.staticDuration',
  'routes.distanceMeters',
  'routes.polyline.encodedPolyline',
  'routes.legs.duration',
  'routes.legs.distanceMeters',
  'routes.legs.steps.travelMode',
  'routes.legs.steps.staticDuration',
  'routes.legs.steps.distanceMeters',
  'routes.legs.steps.polyline.encodedPolyline',
  'routes.legs.steps.transitDetails',
].join(',')

const ROAD_FIELD_MASK = [
  'routes.duration',
  'routes.staticDuration',
  'routes.distanceMeters',
  'routes.polyline.encodedPolyline',
].join(',')

const PLACES_FIELD_MASK = 'places.displayName,places.formattedAddress,places.location'

export function decodeGooglePolyline(encoded: string | undefined): [number, number][] {
  if (!encoded) return []
  const points: [number, number][] = []
  let index = 0
  let lat = 0
  let lng = 0
  while (index < encoded.length) {
    let shift = 0
    let result = 0
    let byte: number
    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20 && index < encoded.length)
    lat += result & 1 ? ~(result >> 1) : result >> 1

    shift = 0
    result = 0
    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20 && index < encoded.length)
    lng += result & 1 ? ~(result >> 1) : result >> 1
    points.push([lat / 1e5, lng / 1e5])
  }
  return points
}

export function parseGoogleSeconds(value: string | undefined): number {
  if (!value) return 0
  const m = /^(\d+(?:\.\d+)?)s$/.exec(value.trim())
  return m ? Math.round(Number(m[1])) : 0
}

function mapVehicleKind(type: string | undefined): TransitVehicleKind {
  switch ((type || '').toUpperCase()) {
    case 'SUBWAY':
    case 'METRO_RAIL':
      return 'SUBWAY'
    case 'RAIL':
    case 'COMMUTER_TRAIN':
    case 'HEAVY_RAIL':
    case 'HIGH_SPEED_TRAIN':
    case 'LONG_DISTANCE_TRAIN':
      return 'RAIL'
    case 'TRAM':
    case 'LIGHT_RAIL':
    case 'MONORAIL':
      return 'TRAM'
    case 'FUNICULAR':
    case 'CABLE_CAR':
    case 'GONDOLA_LIFT':
      return 'FUNICULAR'
    case 'FERRY':
      return 'FERRY'
    default:
      return 'BUS'
  }
}

function mapToGoogleAllowedModes(modes?: TransitSubMode[]): string[] | undefined {
  if (!modes?.length) return undefined
  const out = new Set<string>()
  for (const m of modes) {
    if (m === 'BUS' || m === 'METROBUS' || m === 'MINIBUS') out.add('BUS')
    if (m === 'SUBWAY') out.add('SUBWAY')
    if (m === 'RAIL') out.add('TRAIN')
    if (m === 'TRAM' || m === 'FUNICULAR') out.add('LIGHT_RAIL')
  }
  return out.size ? [...out] : undefined
}

export interface GoogleRouteObject {
  duration?: string
  staticDuration?: string
  distanceMeters?: number
  polyline?: { encodedPolyline?: string }
  legs?: Array<{
    duration?: string
    distanceMeters?: number
    steps?: Array<{
      travelMode?: string
      staticDuration?: string
      distanceMeters?: number
      polyline?: { encodedPolyline?: string }
      transitDetails?: {
        stopDetails?: {
          departureStop?: {
            name?: string
            location?: { latLng?: { latitude?: number; longitude?: number } }
          }
          arrivalStop?: {
            name?: string
            location?: { latLng?: { latitude?: number; longitude?: number } }
          }
          departureTime?: string
          arrivalTime?: string
        }
        headsign?: string
        stopCount?: number
        transitLine?: {
          name?: string
          nameShort?: string
          color?: string
          textColor?: string
          vehicle?: { type?: string; name?: { text?: string } }
        }
      }
    }>
  }>
}

export function parseGoogleRoute(
  route: GoogleRouteObject,
  mode: TravelMode,
  requestedDepartMs: number,
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
): TripCandidate | null {
  const totalSec = parseGoogleSeconds(route.duration) || parseGoogleSeconds(route.staticDuration)
  if (!(totalSec > 0)) return null
  const staticSec = parseGoogleSeconds(route.staticDuration) || totalSec
  const overviewPath = decodeGooglePolyline(route.polyline?.encodedPolyline)
  const fallbackPath: [number, number][] = [
    [from.lat, from.lon],
    [to.lat, to.lon],
  ]

  if (mode !== 'transit') {
    const depart = requestedDepartMs
    const arrive = depart + totalSec * 1000
    const trafficFactor =
      mode === 'car' && staticSec > 0 ? Number(Math.max(1, totalSec / staticSec).toFixed(2)) : undefined
    const trafficDelayMin =
      mode === 'car' && totalSec > staticSec ? Math.round((totalSec - staticSec) / 60) : 0
    return {
      mode,
      source: 'google',
      estimated: false,
      realTime: mode === 'car',
      depart,
      arrive,
      freeFlowMs: mode === 'car' ? staticSec * 1000 : undefined,
      trafficFactor,
      trafficDelayMin,
      distanceMeters: route.distanceMeters,
      path: overviewPath.length >= 2 ? overviewPath : fallbackPath,
      detail: mode === 'car' ? 'Araç' : mode === 'bike' ? 'Bisiklet' : 'Yürüyüş',
    }
  }

  const steps = route.legs?.[0]?.steps ?? []
  const legs: JourneyLeg[] = []
  const stops: TransitStopLeg[] = []
  let walkSeconds = 0
  let cursor = requestedDepartMs
  let firstBoardMs: number | null = null
  let firstWalkBeforeBoardMs = 0

  for (const step of steps) {
    const stepSec = parseGoogleSeconds(step.staticDuration)
    const stepPath = decodeGooglePolyline(step.polyline?.encodedPolyline)

    if (step.travelMode === 'TRANSIT' && step.transitDetails) {
      const td = step.transitDetails
      const sd = td.stopDetails
      const depMs = sd?.departureTime ? Date.parse(sd.departureTime) : cursor
      const arrMs = sd?.arrivalTime ? Date.parse(sd.arrivalTime) : depMs + Math.max(60, stepSec) * 1000
      const lineShort =
        td.transitLine?.nameShort?.trim() ||
        td.transitLine?.name?.trim() ||
        td.transitLine?.vehicle?.name?.text?.trim() ||
        'Hat'
      const vKind = mapVehicleKind(td.transitLine?.vehicle?.type)
      const visual = getLineVisual(lineShort, vKind, td.transitLine?.color, td.transitLine?.textColor)

      if (firstBoardMs === null && Number.isFinite(depMs)) {
        firstBoardMs = depMs
      }

      const fromStop = sd?.departureStop?.name?.trim() || 'Durak'
      const toStop = sd?.arrivalStop?.name?.trim() || 'Durak'
      const depLoc = sd?.departureStop?.location?.latLng
      const arrLoc = sd?.arrivalStop?.location?.latLng
      const stopsList =
        depLoc?.latitude && depLoc?.longitude && arrLoc?.latitude && arrLoc?.longitude
          ? [
              { name: fromStop, lat: depLoc.latitude, lon: depLoc.longitude },
              { name: toStop, lat: arrLoc.latitude, lon: arrLoc.longitude },
            ]
          : undefined

      legs.push({
        mode: vKind,
        line: lineShort,
        lineName: td.transitLine?.name?.trim(),
        color: visual.bg,
        textColor: visual.fg,
        headsign: td.headsign?.trim(),
        from: fromStop,
        to: toStop,
        start: Number.isFinite(depMs) ? depMs : cursor,
        end: Number.isFinite(arrMs) ? arrMs : cursor + stepSec * 1000,
        duration: Math.max(
          60,
          Math.round(
            ((Number.isFinite(arrMs) ? arrMs : cursor) - (Number.isFinite(depMs) ? depMs : cursor)) /
              1000,
          ) || stepSec,
        ),
        distanceMeters: step.distanceMeters,
        stopCount: td.stopCount,
        realTime: true,
        path: stepPath.length >= 2 ? stepPath : undefined,
        stopsList,
      })

      stops.push({
        mode: vKind,
        line: lineShort,
        lineName: td.transitLine?.name?.trim(),
        color: visual.bg,
        textColor: visual.fg,
        headsign: td.headsign?.trim(),
        from: fromStop,
        to: toStop,
        time: Number.isFinite(depMs) ? depMs : cursor,
        arrival: Number.isFinite(arrMs) ? arrMs : cursor + stepSec * 1000,
        stopCount: td.stopCount,
        realTime: true,
      })

      cursor = Number.isFinite(arrMs) ? arrMs : cursor + stepSec * 1000
    } else if (stepSec > 0 || (step.distanceMeters ?? 0) > 25) {
      walkSeconds += stepSec
      if (firstBoardMs === null) firstWalkBeforeBoardMs += stepSec * 1000
      const start = cursor
      const end = cursor + stepSec * 1000
      legs.push({
        mode: stops.length ? 'TRANSFER' : 'WALK',
        line: 'WALK',
        from: stops.at(-1)?.to ?? 'START',
        to: 'NEXT',
        start,
        end,
        duration: stepSec,
        distanceMeters: step.distanceMeters,
        realTime: false,
        path: stepPath.length >= 2 ? stepPath : undefined,
      })
      cursor = end
    }
  }

  for (let i = 0; i < legs.length; i++) {
    if (legs[i].mode === 'WALK' || legs[i].mode === 'TRANSFER') {
      const nextTransit = legs.slice(i + 1).find((l) => l.mode !== 'WALK' && l.mode !== 'TRANSFER')
      if (nextTransit) legs[i].to = nextTransit.from
      else legs[i].to = 'END'
    }
  }

  if (!stops.length) return null

  const actualDepart =
    firstBoardMs !== null
      ? Math.max(requestedDepartMs, firstBoardMs - firstWalkBeforeBoardMs)
      : requestedDepartMs
  const actualArrive = Math.max(cursor, actualDepart + totalSec * 1000)

  let rideAndWalkMs = 0
  for (const l of legs) rideAndWalkMs += l.duration * 1000
  const waitMin = Math.max(0, Math.round((actualArrive - actualDepart - rideAndWalkMs) / MINUTE_MS))

  const allPoints: [number, number][] =
    overviewPath.length >= 2 ? overviewPath : legs.flatMap((l) => l.path ?? [])

  return {
    mode: 'transit',
    source: 'google',
    estimated: false,
    realTime: true,
    depart: actualDepart,
    arrive: actualArrive,
    distanceMeters: route.distanceMeters,
    path: allPoints.length >= 2 ? allPoints : fallbackPath,
    legs,
    stops,
    transfers: Math.max(0, stops.length - 1),
    walk: Math.round(walkSeconds / 60),
    wait: waitMin,
    detail: stops.map((s) => s.line).join(' → '),
    demandRank: tripPeakDemand(stops),
  }
}

async function callComputeRoutes(
  body: Record<string, unknown>,
  fieldMask: string,
  signal?: AbortSignal,
): Promise<GoogleRouteObject[]> {
  const apiKey = getGoogleApiKey()
  if (!apiKey) return []
  if (!consumeGoogleBudget(1)) {
    throw new Error('quota_exhausted')
  }

  const res = await fetch(ROUTES_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': fieldMask,
    },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`google_routes_${res.status}:${errText.slice(0, 120)}`)
  }
  const data = (await res.json()) as { routes?: GoogleRouteObject[] }
  return Array.isArray(data.routes) ? data.routes : []
}

/**
 * Single frugal TRAFFIC_AWARE DRIVE query returning live corridor traffic multiplier
 * (used to realistically calibrate both car AND surface bus/minibus congestion delays!).
 */
export async function queryGoogleLiveTraffic(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  departMs: number,
  lang: 'tr' | 'en' = 'tr',
  signal?: AbortSignal,
): Promise<{ trafficFactor?: number; carTrip?: TripCandidate; quotaExhausted: boolean }> {
  try {
    const safeFuture = Math.max(departMs, Date.now() + 90_000)
    const routes = await callComputeRoutes(
      {
        origin: { location: { latLng: { latitude: from.lat, longitude: from.lon } } },
        destination: { location: { latLng: { latitude: to.lat, longitude: to.lon } } },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
        departureTime: new Date(safeFuture).toISOString(),
        languageCode: lang === 'en' ? 'en-US' : 'tr-TR',
        units: 'METRIC',
      },
      ROAD_FIELD_MASK,
      signal,
    )
    if (!routes[0]) return { quotaExhausted: false }
    const carTrip = parseGoogleRoute(routes[0], 'car', departMs, from, to) ?? undefined
    return {
      trafficFactor: carTrip?.trafficFactor,
      carTrip,
      quotaExhausted: false,
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'quota_exhausted') {
      return { quotaExhausted: true }
    }
    return { quotaExhausted: false }
  }
}

export async function queryGoogleTransit(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  start: number,
  end: number,
  lang: 'tr' | 'en' = 'tr',
  signal?: AbortSignal,
  transitModes?: TransitSubMode[],
): Promise<{ trips: TripCandidate[]; quotaExhausted: boolean }> {
  const slots = end - start <= 20 * MINUTE_MS ? [start] : [start, Math.round((start + end) / 2)]
  const trips: TripCandidate[] = []
  let quotaExhausted = false
  const allowedTravelModes = mapToGoogleAllowedModes(transitModes)

  for (const departMs of slots) {
    try {
      const body: Record<string, unknown> = {
        origin: { location: { latLng: { latitude: from.lat, longitude: from.lon } } },
        destination: { location: { latLng: { latitude: to.lat, longitude: to.lon } } },
        travelMode: 'TRANSIT',
        departureTime: new Date(departMs).toISOString(),
        computeAlternativeRoutes: true,
        languageCode: lang === 'en' ? 'en-US' : 'tr-TR',
        units: 'METRIC',
      }
      if (allowedTravelModes) {
        body.transitPreferences = { allowedTravelModes }
      }
      const routes = await callComputeRoutes(body, TRANSIT_FIELD_MASK, signal)
      for (const r of routes) {
        const parsed = parseGoogleRoute(r, 'transit', departMs, from, to)
        if (parsed) trips.push(parsed)
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'quota_exhausted') {
        quotaExhausted = true
        break
      }
      throw err
    }
  }

  return { trips, quotaExhausted }
}

export async function queryGoogleRoad(
  mode: 'car' | 'bike' | 'foot',
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  start: number,
  end: number,
  lang: 'tr' | 'en' = 'tr',
  signal?: AbortSignal,
): Promise<{ trips: TripCandidate[]; quotaExhausted: boolean }> {
  const travelMode = mode === 'car' ? 'DRIVE' : mode === 'bike' ? 'BICYCLE' : 'WALK'
  const slots = mode === 'car' && end > start ? [start, end] : [start]
  const trips: TripCandidate[] = []
  let quotaExhausted = false

  for (const departMs of slots) {
    try {
      const body: Record<string, unknown> = {
        origin: { location: { latLng: { latitude: from.lat, longitude: from.lon } } },
        destination: { location: { latLng: { latitude: to.lat, longitude: to.lon } } },
        travelMode,
        languageCode: lang === 'en' ? 'en-US' : 'tr-TR',
        units: 'METRIC',
      }
      if (mode === 'car') {
        body.routingPreference = 'TRAFFIC_AWARE'
        body.departureTime = new Date(Math.max(departMs, Date.now() + 90_000)).toISOString()
      }
      const routes = await callComputeRoutes(body, ROAD_FIELD_MASK, signal)
      if (routes[0]) {
        const parsed = parseGoogleRoute(routes[0], mode, departMs, from, to)
        if (parsed) trips.push(parsed)
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'quota_exhausted') {
        quotaExhausted = true
        break
      }
      throw err
    }
  }

  return { trips, quotaExhausted }
}

export async function searchGooglePlaces(
  query: string,
  lang: 'tr' | 'en' = 'tr',
  signal?: AbortSignal,
): Promise<Place[]> {
  const apiKey = getGoogleApiKey()
  if (!apiKey || !consumeGoogleBudget(1)) return []

  const res = await fetch(PLACES_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': PLACES_FIELD_MASK,
    },
    body: JSON.stringify({
      textQuery: `${query}, İstanbul`,
      languageCode: lang === 'en' ? 'en' : 'tr',
      regionCode: 'TR',
      maxResultCount: 6,
      locationBias: {
        rectangle: {
          low: { latitude: 40.75, longitude: 27.95 },
          high: { latitude: 41.62, longitude: 29.98 },
        },
      },
    }),
    signal,
    cache: 'no-store',
  })

  if (!res.ok) return []
  const data = (await res.json()) as {
    places?: Array<{
      displayName?: { text?: string }
      formattedAddress?: string
      location?: { latitude?: number; longitude?: number }
    }>
  }

  return (data.places ?? [])
    .filter((p) => Number.isFinite(p.location?.latitude) && Number.isFinite(p.location?.longitude))
    .map((p) => {
      const short = p.displayName?.text?.trim() || query
      const addr = p.formattedAddress?.trim() || 'İstanbul'
      return {
        name: addr.includes(short) ? addr : `${short}, ${addr}`,
        short,
        subtitle: addr.replace(/,?\s*T[üu]rkiye$/i, ''),
        lat: p.location!.latitude!,
        lon: p.location!.longitude!,
        source: 'google' as const,
      }
    })
}
