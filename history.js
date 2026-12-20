import data from './history-data.js'

// Descriptive context and time-of-day traffic speed curve.
// Derived from https://data.ibb.gov.tr/dataset/hourly-traffic-density-data-set
// Istanbul Metropolitan Municipality Open Data License https://data.ibb.gov.tr/license
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul', weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
})

// 75th-percentile off-peak reference speed across all 48 Istanbul hourly buckets
const speedsSorted = data.map(([kmh]) => kmh).sort((a, b) => a - b)
const REF_OFFPEAK_KMH = speedsSorted[Math.floor(speedsSorted.length * 0.75)] || 36

export function historicalSpeed(epochMillis) {
  if (!Number.isFinite(epochMillis) || Math.abs(epochMillis)>8.64e15) throw new RangeError('Invalid timestamp')
  const parts=Object.fromEntries(clock.formatToParts(epochMillis).map(p=>[p.type,p.value]))
  const hour=Number(parts.hour)
  const weekend=parts.weekday==='Sat'||parts.weekday==='Sun'
  const [kmh,samples]=data[hour+(weekend?24:0)]
  return {kmh,samples,hour,weekend}
}

export function interpolatedSpeed(epochMillis) {
  const cur = historicalSpeed(epochMillis)
  const parts = Object.fromEntries(clock.formatToParts(epochMillis).map(p => [p.type, p.value]))
  const frac = Number(parts.minute) / 60
  const next = historicalSpeed(epochMillis + 3600_000)
  const kmh = Number((cur.kmh + (next.kmh - cur.kmh) * frac).toFixed(1))
  return {...cur, kmh}
}

/**
 * Expand a single OSRM car candidate across [start, end] using IBB hourly speed profiles
 * so departure-time comparison reflects Istanbul peak vs off-peak congestion waves
 * without making extra OSRM network requests.
 */
export function expandRoadWindow(baseTrip, start, end, stepMinutes = 15) {
  if (!baseTrip || baseTrip.mode !== 'car') return baseTrip ? [baseTrip] : []
  const baseMs = baseTrip.arrive - baseTrip.depart
  if (!(baseMs > 0) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return [baseTrip]
  const minute = 60_000
  const spanMin = Math.max(0, Math.round((end - start) / minute))
  const step = Math.max(5, stepMinutes)
  const times = []
  for (let m = 0; m <= spanMin; m += step) times.push(start + m * minute)
  if (times.at(-1) < end) times.push(end)

  return times.map(depart => {
    // Evaluate midpoint speed of the trip for smoother peak-entry accuracy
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
