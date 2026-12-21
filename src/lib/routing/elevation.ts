import { haversineMeters } from './backbone'
import type { ElevationSummary } from './types'

const OPEN_METEO_ELEVATION = 'https://api.open-meteo.com/v1/elevation'

interface CacheEntry {
  summary: ElevationSummary
  expiresAt: number
}

const globalElev = globalThis as unknown as { __routempoElev?: Map<string, CacheEntry> }

function getElevCache(): Map<string, CacheEntry> {
  if (!globalElev.__routempoElev) globalElev.__routempoElev = new Map()
  return globalElev.__routempoElev
}

/** Downsample a polyline evenly to N points (keeping start and end). */
export function samplePathPoints(path: [number, number][], maxPoints = 32): [number, number][] {
  if (path.length <= maxPoints) return path
  const out: [number, number][] = []
  const step = (path.length - 1) / (maxPoints - 1)
  for (let i = 0; i < maxPoints; i++) {
    out.push(path[Math.round(i * step)])
  }
  return out
}

/** Compute ascent, descent, max grade %, and hilliness from sampled coordinates + elevations. */
export function computeElevationMetrics(
  points: [number, number][],
  heights: number[],
): ElevationSummary {
  const n = Math.min(points.length, heights.length)
  if (n < 2) {
    return {
      profile: heights.slice(0, 24),
      ascentMeters: 0,
      descentMeters: 0,
      maxGradePct: 0,
      hilliness: 'flat',
    }
  }

  let ascent = 0
  let descent = 0
  let maxGrade = 0

  for (let i = 1; i < n; i++) {
    const dh = heights[i] - heights[i - 1]
    const dist = Math.max(
      25,
      haversineMeters(
        { lat: points[i - 1][0], lon: points[i - 1][1] },
        { lat: points[i][0], lon: points[i][1] },
      ),
    )
    // Filter tiny <1.5m DEM jitter
    if (dh > 1.5) ascent += dh
    else if (dh < -1.5) descent += -dh

    if (dh > 0 && dist >= 40) {
      const grade = (dh / dist) * 100
      if (grade > maxGrade && grade <= 35) maxGrade = grade
    }
  }

  const ascentMeters = Math.round(ascent)
  const descentMeters = Math.round(descent)
  const maxGradePct = Number(maxGrade.toFixed(1))

  const hilliness: ElevationSummary['hilliness'] =
    ascentMeters >= 110 || maxGradePct >= 7.5
      ? 'steep'
      : ascentMeters >= 45 || maxGradePct >= 4.2
        ? 'moderate'
        : 'flat'

  return {
    profile: heights.slice(0, n).map((h) => Math.round(h)),
    ascentMeters,
    descentMeters,
    maxGradePct,
    hilliness,
  }
}

/**
 * Fetch real Copernicus DEM elevations via free Open-Meteo Elevation API (zero key!)
 * for up to 3 candidate route polylines in ONE batched HTTP request (<= 96 coordinates).
 */
export async function enrichElevationsBatch(
  paths: [number, number][][],
  signal?: AbortSignal,
): Promise<(ElevationSummary | undefined)[]> {
  if (!paths.length) return []

  const cache = getElevCache()
  const now = Date.now()
  const results: (ElevationSummary | undefined)[] = new Array(paths.length)
  const pending: Array<{ idx: number; key: string; sampled: [number, number][] }> = []

  const ptsPerRoute = Math.max(12, Math.min(30, Math.floor(96 / Math.max(1, paths.length))))

  for (let i = 0; i < paths.length; i++) {
    const p = paths[i]
    if (!p || p.length < 2) continue
    const sampled = samplePathPoints(p, ptsPerRoute)
    const key = sampled
      .map(([lat, lon]) => `${lat.toFixed(3)},${lon.toFixed(3)}`)
      .join('|')
    const hit = cache.get(key)
    if (hit && hit.expiresAt > now) {
      results[i] = hit.summary
    } else {
      pending.push({ idx: i, key, sampled })
    }
  }

  if (!pending.length) return results

  const allLats: string[] = []
  const allLons: string[] = []
  for (const item of pending) {
    for (const [lat, lon] of item.sampled) {
      allLats.push(lat.toFixed(5))
      allLons.push(lon.toFixed(5))
    }
  }

  try {
    const url = `${OPEN_METEO_ELEVATION}?latitude=${allLats.join(',')}&longitude=${allLons.join(',')}`
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Routempo/3.0' },
      signal,
      cache: 'no-store',
    })
    if (!res.ok) return results
    const data = (await res.json()) as { elevation?: number[] }
    const elevs = data.elevation
    if (!Array.isArray(elevs)) return results

    let offset = 0
    for (const item of pending) {
      const slice = elevs.slice(offset, offset + item.sampled.length)
      offset += item.sampled.length
      if (slice.length === item.sampled.length) {
        const summary = computeElevationMetrics(item.sampled, slice)
        results[item.idx] = summary
        if (cache.size > 200) cache.clear()
        cache.set(item.key, { summary, expiresAt: now + 15 * 60_000 })
      }
    }
  } catch {
    // Gracefully skip elevation enrichment on network timeout
  }

  return results
}
