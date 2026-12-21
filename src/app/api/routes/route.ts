import { NextRequest, NextResponse } from 'next/server'
import { planBackbone } from '@/lib/routing/backbone'
import { enrichElevationsBatch } from '@/lib/routing/elevation'
import { filterTrips } from '@/lib/routing/engine'
import { queryGoogleLiveTraffic, queryGoogleTransit } from '@/lib/routing/google-routes'
import { expandRoadWindow } from '@/lib/routing/history'
import { getGtfsStats, planIstanbulGtfs, roadCongestionFactor } from '@/lib/routing/istanbul-gtfs'
import { queryOsrmRoad } from '@/lib/routing/osrm'
import {
  getCachedRoute,
  getGoogleApiKey,
  getProviderStatus,
  setCachedRoute,
} from '@/lib/routing/quota'
import { scoreCandidates } from '@/lib/routing/scoring'
import { queryTransitous } from '@/lib/routing/transitous'
import {
  ALL_TRANSIT_SUBMODES,
  type HillPreference,
  type RouteRequestPayload,
  type RouteResponsePayload,
  type TransitSubMode,
  type TravelMode,
  type TripCandidate,
} from '@/lib/routing/types'

export const dynamic = 'force-dynamic'

const VALID_MODES: TravelMode[] = ['transit', 'car', 'bike', 'foot']
const VALID_SUBMODES = new Set<string>(ALL_TRANSIT_SUBMODES)

function validCoord(lat: unknown, lon: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= 40.5 &&
    lat <= 41.8 &&
    lon >= 27.6 &&
    lon <= 30.2
  )
}

export async function POST(request: NextRequest) {
  let body: RouteRequestPayload
  try {
    body = (await request.json()) as RouteRequestPayload
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 })
  }

  if (
    !body?.from ||
    !body?.to ||
    !validCoord(body.from.lat, body.from.lon) ||
    !validCoord(body.to.lat, body.to.lon)
  ) {
    return NextResponse.json({ error: 'invalid_coordinates' }, { status: 400 })
  }

  const start = Number(body.start)
  const end = Number(body.end)
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    end < start ||
    end - start > 360 * 60_000
  ) {
    return NextResponse.json({ error: 'invalid_window' }, { status: 400 })
  }

  const lo = typeof body.lo === 'number' && Number.isSafeInteger(body.lo) ? body.lo : start
  const hi = typeof body.hi === 'number' && Number.isSafeInteger(body.hi) ? body.hi : Infinity
  const vehicles =
    typeof body.vehicles === 'number' && Number.isSafeInteger(body.vehicles) && body.vehicles >= 1
      ? body.vehicles
      : Infinity
  const walk =
    typeof body.walk === 'number' && Number.isFinite(body.walk) && body.walk >= 0
      ? body.walk
      : Infinity
  const lang = body.lang === 'en' ? 'en' : 'tr'
  const hillPreference: HillPreference =
    body.hillPreference === 'flat' || body.hillPreference === 'fast'
      ? body.hillPreference
      : 'balanced'

  const requestedModes = (body.modes ?? ['transit']).filter((m): m is TravelMode =>
    VALID_MODES.includes(m),
  )
  const modes: TravelMode[] = requestedModes.length ? requestedModes : ['transit']

  const transitModes = (body.transitModes ?? [...ALL_TRANSIT_SUBMODES]).filter(
    (m): m is TransitSubMode => VALID_SUBMODES.has(m),
  )
  const activeSubModes: TransitSubMode[] = transitModes.length
    ? transitModes
    : [...ALL_TRANSIT_SUBMODES]

  const googleConfigured = Boolean(getGoogleApiKey())

  const cacheKey = JSON.stringify([
    Number(body.from.lat.toFixed(4)),
    Number(body.from.lon.toFixed(4)),
    Number(body.to.lat.toFixed(4)),
    Number(body.to.lon.toFixed(4)),
    Math.round(start / 300_000),
    Math.round(end / 300_000),
    lo === start ? 0 : Math.round(lo / 300_000),
    hi === Infinity ? 0 : Math.round(hi / 300_000),
    modes.slice().sort().join(','),
    activeSubModes.slice().sort().join(','),
    hillPreference,
    vehicles === Infinity ? 0 : vehicles,
    walk === Infinity ? 0 : walk,
    lang,
    googleConfigured,
  ])

  const cached = getCachedRoute<RouteResponsePayload>(cacheKey)
  if (cached) {
    return NextResponse.json({ ...cached, quota: getProviderStatus(getGtfsStats()) })
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 14_000)

  const candidates: TripCandidate[] = []
  const failed: TravelMode[] = []
  const usedProvider: {
    transit: RouteResponsePayload['provider']['transit']
    road: RouteResponsePayload['provider']['road']
  } = { transit: 'none', road: 'none' }
  let quotaExhausted = false
  let liveTrafficFactor: number | undefined
  let googleCarBase: TripCandidate | undefined

  try {
    // Step 1: When Google key is configured AND transit or car is requested, fetch 1 frugal TRAFFIC_AWARE drive probe
    // so BOTH car AND surface buses/minibuses reflect live Istanbul road traffic!
    if (googleConfigured && (modes.includes('car') || modes.includes('transit'))) {
      const live = await queryGoogleLiveTraffic(
        body.from,
        body.to,
        start,
        lang,
        controller.signal,
      )
      if (live.quotaExhausted) quotaExhausted = true
      liveTrafficFactor = live.trafficFactor
      googleCarBase = live.carTrip
    }

    const effectiveRoadTraffic = roadCongestionFactor(start, liveTrafficFactor)
    const tasks: Promise<void>[] = []

    if (modes.includes('transit')) {
      tasks.push(
        (async () => {
          // A2 Architecture: Official IBB GTFS FIRST (all 8 sub-modes incl. Minibus & Teleferik, 3-round RAPTOR + rail-hybrid diversity, calibrated with live traffic!)
          let transitTrips = planIstanbulGtfs(body.from, body.to, start, end, {
            vehicles,
            walk,
            transitModes: activeSubModes,
            liveTrafficFactor,
          })
          if (transitTrips.length) {
            usedProvider.transit = 'ibb-gtfs'
          }

          // Supplement with Google Transit ONLY if GTFS returned < 2 options (keeps Google quota super low!)
          if (transitTrips.length < 2 && googleConfigured && !quotaExhausted) {
            try {
              const g = await queryGoogleTransit(
                body.from,
                body.to,
                start,
                end,
                lang,
                controller.signal,
                activeSubModes,
              )
              if (g.quotaExhausted) quotaExhausted = true
              if (g.trips.length) {
                transitTrips = [...transitTrips, ...g.trips]
                if (usedProvider.transit === 'none') usedProvider.transit = 'google'
              }
            } catch {
              // Keep GTFS cleanly
            }
          }

          if (!transitTrips.length) {
            try {
              const t = await queryTransitous(body.from, body.to, start, end, controller.signal)
              if (t.length) {
                transitTrips = t
                usedProvider.transit = 'transitous'
              }
            } catch {
              // Fall through
            }
          }

          if (!transitTrips.length) {
            const b = planBackbone(body.from, body.to, start, end, { vehicles, walk })
            if (b.length) {
              transitTrips = b
              usedProvider.transit = 'backbone'
            }
          }

          if (transitTrips.length) candidates.push(...transitTrips)
          else failed.push('transit')
        })(),
      )
    }

    if (modes.includes('car')) {
      tasks.push(
        (async () => {
          let carTrips: TripCandidate[] = []
          if (googleCarBase) {
            // Expand live Google base route across the full departure window using IBB hourly congestion curve
            const freeBase: TripCandidate = {
              ...googleCarBase,
              arrive:
                googleCarBase.depart +
                (googleCarBase.freeFlowMs ?? googleCarBase.arrive - googleCarBase.depart),
            }
            carTrips = expandRoadWindow(freeBase, start, end, 15).map((t) => {
              const blendedFactor = roadCongestionFactor(t.depart, liveTrafficFactor)
              const baseMs = t.freeFlowMs ?? t.arrive - t.depart
              const adjMs = Math.round(baseMs * blendedFactor)
              return {
                ...t,
                source: 'google',
                realTime: true,
                trafficFactor: blendedFactor,
                trafficDelayMin: Math.max(0, Math.round((adjMs - baseMs) / 60_000)),
                arrive: t.depart + adjMs,
              }
            })
            usedProvider.road = 'google'
          }

          if (!carTrips.length) {
            try {
              const o = await queryOsrmRoad('car', body.from, body.to, start, end, controller.signal)
              if (o.length) {
                carTrips = o.map((t) => ({
                  ...t,
                  trafficDelayMin: Math.max(
                    0,
                    Math.round((t.arrive - t.depart - (t.freeFlowMs ?? t.arrive - t.depart)) / 60_000),
                  ),
                }))
                if (usedProvider.road === 'none') usedProvider.road = 'osrm'
              }
            } catch {
              // Mark failed below
            }
          }

          if (carTrips.length) candidates.push(...carTrips)
          else failed.push('car')
        })(),
      )
    }

    for (const activeMode of modes.filter((m): m is 'bike' | 'foot' => m === 'bike' || m === 'foot')) {
      tasks.push(
        (async () => {
          try {
            const altTrips = await queryOsrmRoad(
              activeMode,
              body.from,
              body.to,
              start,
              end,
              controller.signal,
            )
            if (altTrips.length) {
              // Batch fetch real Open-Meteo Copernicus DEM elevations for ALL bike/foot alternatives!
              const elevs = await enrichElevationsBatch(
                altTrips.map((t) => t.path),
                controller.signal,
              )
              const enriched = altTrips.map((t, i) => {
                const elevation = elevs[i]
                // Adjust bike/walk travel time slightly for steep Istanbul climbs
                const extraClimbMin = elevation
                  ? Math.round(
                      (elevation.ascentMeters / (activeMode === 'bike' ? 95 : 140)),
                    )
                  : 0
                return {
                  ...t,
                  arrive: t.arrive + extraClimbMin * 60_000,
                  elevation,
                }
              })
              // Tag the flattest alternative explicitly
              if (enriched.length >= 2) {
                let flatIdx = 0
                for (let i = 1; i < enriched.length; i++) {
                  if (
                    (enriched[i].elevation?.ascentMeters ?? Infinity) <
                    (enriched[flatIdx].elevation?.ascentMeters ?? Infinity)
                  ) {
                    flatIdx = i
                  }
                }
                enriched[flatIdx].routeTag = 'flattest'
              }
              candidates.push(...enriched)
              if (usedProvider.road === 'none') usedProvider.road = 'osrm'
            } else {
              failed.push(activeMode)
            }
          } catch {
            failed.push(activeMode)
          }
        })(),
      )
    }

    await Promise.all(tasks)

    const filtered = filterTrips(candidates, { start, end, lo, hi, vehicles, walk })
    const scoredMatches = scoreCandidates(filtered.matches, hillPreference)
    const scoredNear = scoreCandidates(filtered.near, hillPreference)

    const payload: RouteResponsePayload = {
      matches: scoredMatches,
      near: scoredNear,
      failed,
      roadTrafficFactor: effectiveRoadTraffic,
      provider: {
        transit: usedProvider.transit,
        road: usedProvider.road,
        googleActive: usedProvider.transit === 'google' || usedProvider.road === 'google',
        hereActive: false,
        quotaExhausted,
      },
      quota: getProviderStatus(getGtfsStats()),
    }

    if (payload.matches.length || payload.near.length) {
      setCachedRoute(cacheKey, payload)
    }

    return NextResponse.json(payload)
  } finally {
    clearTimeout(timer)
  }
}
