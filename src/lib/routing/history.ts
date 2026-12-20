import { ISTANBUL_HOURLY_SPEEDS } from './history-data'
import { MINUTE_MS } from './time'
import type { TripCandidate } from './types'

// Descriptive context and time-of-day traffic speed curve.
// Derived from https://data.ibb.gov.tr/dataset/hourly-traffic-density-data-set
const clockFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const speedsSorted = [...ISTANBUL_HOURLY_SPEEDS].map(([kmh]) => kmh).sort((a, b) => a - b)
const REF_OFFPEAK_KMH = speedsSorted[Math.floor(speedsSorted.length * 0.75)] || 36

export interface SpeedBucket {
  kmh: number
  samples: number
  hour: number
  weekend: boolean
}

export function historicalSpeed(epochMillis: number): SpeedBucket {
  if (!Number.isFinite(epochMillis) || Math.abs(epochMillis) > 8.64e15) {
    throw new RangeError('Invalid timestamp')
  }
  const parts = Object.fromEntries(
    clockFmt.formatToParts(epochMillis).map((p) => [p.type, p.value]),
  )
  const hour = Number(parts.hour)
  const weekend = parts.weekday === 'Sat' || parts.weekday === 'Sun'
  const [kmh, samples] = ISTANBUL_HOURLY_SPEEDS[hour + (weekend ? 24 : 0)]
  return { kmh, samples, hour, weekend }
}

export function interpolatedSpeed(epochMillis: number): SpeedBucket {
  const cur = historicalSpeed(epochMillis)
  const parts = Object.fromEntries(
    clockFmt.formatToParts(epochMillis).map((p) => [p.type, p.value]),
  )
  const frac = Number(parts.minute) / 60
  const next = historicalSpeed(epochMillis + 3_600_000)
  const kmh = Number((cur.kmh + (next.kmh - cur.kmh) * frac).toFixed(1))
  return { ...cur, kmh }
}

/**
 * Expand a free-flow OSRM car trip across [start, end] using IBB hourly speed profiles
 * so departure-time comparison reflects Istanbul peak vs off-peak congestion waves.
 */
export function expandRoadWindow(
  baseTrip: TripCandidate | null,
  start: number,
  end: number,
  stepMinutes = 15,
): TripCandidate[] {
  if (!baseTrip) return []
  if (baseTrip.mode !== 'car') return [baseTrip]
  const baseMs = baseTrip.arrive - baseTrip.depart
  if (!(baseMs > 0) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) {
    return [baseTrip]
  }
  const spanMin = Math.max(0, Math.round((end - start) / MINUTE_MS))
  const step = Math.max(5, stepMinutes)
  const times: number[] = []
  for (let m = 0; m <= spanMin; m += step) times.push(start + m * MINUTE_MS)
  if ((times.at(-1) ?? start) < end) times.push(end)

  return times.map((depart) => {
    const mid = interpolatedSpeed(depart + Math.round(baseMs / 2))
    const rawFactor = REF_OFFPEAK_KMH / Math.max(10, mid.kmh)
    const trafficFactor = Number(Math.min(2.25, Math.max(1.0, rawFactor)).toFixed(2))
    const adjustedMs = Math.round(baseMs * trafficFactor)
    return {
      ...baseTrip,
      depart,
      arrive: depart + adjustedMs,
      freeFlowMs: baseMs,
      trafficFactor,
      historicalKmh: mid.kmh,
      estimatedTraffic: true,
    }
  })
}
