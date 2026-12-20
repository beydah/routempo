import { NextRequest, NextResponse } from 'next/server'
import { searchHubs } from '@/lib/routing/backbone'
import { searchGooglePlaces } from '@/lib/routing/google-routes'
import { searchFreePlaces } from '@/lib/routing/transitous'
import { getCachedPlaces, getGoogleApiKey, setCachedPlaces } from '@/lib/routing/quota'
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
  let remote: Place[] = []
  let provider = 'hub'

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5500)

  try {
    if (getGoogleApiKey()) {
      remote = await searchGooglePlaces(q, lang, controller.signal)
      if (remote.length) provider = 'google'
    }
    if (!remote.length) {
      remote = await searchFreePlaces(q, controller.signal)
      if (remote.length) provider = 'photon'
    }
  } catch {
    // Keep hubs gracefully if remote fails or times out
  } finally {
    clearTimeout(timer)
  }

  // Merge: instant Istanbul hubs + remote hits, deduplicating within ~220m
  const merged: Place[] = []
  const addUnique = (p: Place) => {
    const dup = merged.some(
      (m) => Math.abs(m.lat - p.lat) < 0.002 && Math.abs(m.lon - p.lon) < 0.0025,
    )
    if (!dup) merged.push(p)
  }

  // Put Google Places first if active, else hubs first so instant Istanbul hubs rank cleanly
  if (provider === 'google') {
    for (const p of remote) addUnique(p)
    for (const h of hubs) addUnique(h)
  } else {
    for (const h of hubs) addUnique(h)
    for (const p of remote) addUnique(p)
  }

  const payload = { places: merged.slice(0, 7), provider }
  setCachedPlaces(cacheKey, payload)
  return NextResponse.json(payload)
}
