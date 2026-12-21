import { NextRequest, NextResponse } from 'next/server'
import { searchHubs } from '@/lib/routing/backbone'
import { searchGooglePlaces } from '@/lib/routing/google-routes'
import { searchHerePlaces } from '@/lib/routing/here-routes'
import { searchGtfsStops } from '@/lib/routing/istanbul-gtfs'
import {
  getCachedPlaces,
  getGoogleApiKey,
  getHereApiKey,
  setCachedPlaces,
} from '@/lib/routing/quota'
import { searchFreePlaces } from '@/lib/routing/transitous'
import type { Place } from '@/lib/routing/types'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get('q') || '').trim()
  const lang = request.nextUrl.searchParams.get('lang') === 'en' ? 'en' : 'tr'

  if (q.length < 2 || q.length > 140) {
    return NextResponse.json({ places: [] as Place[], provider: 'none' })
  }

  const cacheKey = `${lang}:${q.toLowerCase()}`
  const cached = getCachedPlaces<{ places: Place[]; provider: string }>(cacheKey)
  if (cached) {
    return NextResponse.json(cached)
  }

  const hubs = searchHubs(q)
  const gtfsStops = searchGtfsStops(q, 5)
  let remote: Place[] = []
  let provider = gtfsStops.length ? 'ibb-gtfs' : 'hub'

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5500)

  try {
    if (getGoogleApiKey()) {
      remote = await searchGooglePlaces(q, lang, controller.signal)
      if (remote.length) provider = 'google'
    }
    if (!remote.length && getHereApiKey()) {
      remote = await searchHerePlaces(q, lang, controller.signal)
      if (remote.length) provider = 'here'
    }
    if (!remote.length) {
      remote = await searchFreePlaces(q, controller.signal)
      if (remote.length && provider === 'hub') provider = 'photon'
    }
  } catch {
    // Keep hubs + local 14,082 IBB GTFS stops cleanly
  } finally {
    clearTimeout(timer)
  }

  const merged: Place[] = []
  const addUnique = (p: Place) => {
    const dup = merged.some(
      (m) => Math.abs(m.lat - p.lat) < 0.0018 && Math.abs(m.lon - p.lon) < 0.0022,
    )
    if (!dup) merged.push(p)
  }

  if (provider === 'google' || provider === 'here') {
    for (const p of remote) addUnique(p)
    for (const h of hubs) addUnique(h)
    for (const s of gtfsStops) addUnique(s)
  } else {
    for (const h of hubs) addUnique(h)
    for (const p of remote) addUnique(p)
    for (const s of gtfsStops) addUnique(s)
  }

  const payload = { places: merged.slice(0, 7), provider }
  setCachedPlaces(cacheKey, payload)
  return NextResponse.json(payload)
}
