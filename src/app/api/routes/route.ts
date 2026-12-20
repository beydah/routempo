import { NextRequest, NextResponse } from 'next/server'
import { planBackbone } from '@/lib/routing/backbone'
import { filterTrips } from '@/lib/routing/engine'
import { queryGoogleRoad, queryGoogleTransit } from '@/lib/routing/google-routes'
import { queryOsrmRoad } from '@/lib/routing/osrm'
import {
  getCachedRoute,
  getGoogleApiKey,
  getProviderStatus,
  setCachedRoute,
} from '@/lib/routing/quota'
import { queryTransitous } from '@/lib/routing/transitous'
import type {
  RouteRequestPayload,
  RouteResponsePayload,
  TravelMode,
  TripCandidate,
} from '@/lib/routing/types'

export const dynamic = 'force-dynamic'

const VALID_MODES: TravelMode[] = ['transit', 'car', 'bike', 'foot']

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

  if (!body?.from || !body?.to || !validCoord(body.from.lat, body.from.lon) || !validCoord(body.to.lat, body.to.lon)) {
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

  const requestedModes = (body.modes ?? ['transit', 'car']).filter((m): m is TravelMode =>
    VALID_MODES.includes(m),
  )
  const modes: TravelMode[] = requestedModes.length ? requestedModes : ['transit', 'car']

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
    vehicles === Infinity ? 0 : vehicles,
    walk === Infinity ? 0 : walk,
    lang,
    Boolean(getGoogleApiKey()),
  ])

  const cached = getCachedRoute<RouteResponsePayload>(cacheKey)
  if (cached) {
    return NextResponse.json({ ...cached, quota: getProviderStatus() })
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
  const googleConfigured = Boolean(getGoogleApiKey())

  try {
    const tasks: Promise<void>[] = []

    if (modes.includes('transit')) {
      tasks.push(
        (async () => {
          let transitTrips: TripCandidate[] = []

          // 1. Primary: Google Routes API v2 (full Istanbul IETT, metro, Marmaray, Metrobüs, ferry)
          if (googleConfigured) {
            try {
              const g = await queryGoogleTransit(
                body.from,
                body.to,
                start,
                end,
                lang,
                controller.signal,
              )
              if (g.quotaExhausted) quotaExhausted = true
              if (g.trips.length) {
                transitTrips = g.trips
                usedProvider.transit = 'google'
              }
            } catch {
              // Fall through cleanly to free fallback
            }
          }

          // 2. Secondary: Transitous open GTFS router
          if (!transitTrips.length) {
            try {
              const t = await queryTransitous(body.from, body.to, start, end, controller.signal)
              if (t.length) {
                transitTrips = t
                usedProvider.transit = 'transitous'
              }
            } catch {
              // Fall through to Istanbul backbone
            }
          }

          // 3. Always-on Istanbul multimodal backbone + IETT trunk bus corridors (55T, 38T, TM13, etc.)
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

    for (const mode of modes.filter((m): m is 'car' | 'bike' | 'foot' => m !== 'transit')) {
      tasks.push(
        (async () => {
          let roadTrips: TripCandidate[] = []

          if (googleConfigured && mode !== 'bike') {
            try {
              const g = await queryGoogleRoad(
                mode,
                body.from,
                body.to,
                start,
                end,
                lang,
                controller.signal,
              )
              if (g.quotaExhausted) quotaExhausted = true
              if (g.trips.length) {
                roadTrips = g.trips
                usedProvider.road = 'google'
              }
            } catch {
              // Fall through to OSRM
            }
          }

          if (!roadTrips.length) {
            try {
              const o = await queryOsrmRoad(mode, body.from, body.to, start, end, controller.signal)
              if (o.length) {
                roadTrips = o
                if (usedProvider.road === 'none') usedProvider.road = 'osrm'
              }
            } catch {
              // Mark mode failed below
            }
          }

          if (roadTrips.length) candidates.push(...roadTrips)
          else failed.push(mode)
        })(),
      )
    }

    await Promise.all(tasks)
  } finally {
    clearTimeout(timer)
  }

  const filtered = filterTrips(candidates, { start, end, lo, hi, vehicles, walk })

  const payload: RouteResponsePayload = {
    matches: filtered.matches,
    near: filtered.near,
    failed,
    provider: {
      transit: usedProvider.transit,
      road: usedProvider.road,
      googleActive: usedProvider.transit === 'google' || usedProvider.road === 'google',
      quotaExhausted,
    },
    quota: getProviderStatus(),
  }

  if (payload.matches.length || payload.near.length) {
    setCachedRoute(cacheKey, payload)
  }

  return NextResponse.json(payload)
}
