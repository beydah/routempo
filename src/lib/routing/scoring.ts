import { durationMs } from './engine'
import type { HillPreference, SortMode, TripCandidate } from './types'

const istHourFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul',
  hour: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
})

function fallbackCrowding(departMs: number, mode: TripCandidate['mode'], hasRail: boolean): number {
  const parts = Object.fromEntries(
    istHourFmt.formatToParts(departMs).map((p) => [p.type, p.value]),
  )
  const h = Number(parts.hour)
  const weekend = parts.weekday === 'Sat' || parts.weekday === 'Sun'
  if (mode === 'foot' || mode === 'bike') return 10
  if (mode === 'car') {
    if (weekend) return h >= 13 && h <= 19 ? 58 : 30
    if ((h >= 7 && h <= 9) || (h >= 17 && h <= 19)) return 88
    if (h >= 10 && h <= 16) return 54
    return 24
  }
  if (weekend) return h >= 12 && h <= 20 ? 52 : 25
  if ((h >= 7 && h <= 9) || (h >= 17 && h <= 19)) return hasRail ? 76 : 86
  if (h >= 10 && h <= 16) return 46
  return 22
}

/**
 * Compute Energy Score (0..100, higher = easier/calmer) and Time+Energy Composite Score (0..100)
 * across all candidates so Routempo highlights the best time & lowest-effort commute.
 */
export function scoreCandidates(
  trips: TripCandidate[],
  hillPreference: HillPreference = 'balanced',
): TripCandidate[] {
  if (!trips.length) return []

  const durs = trips.map((t) => durationMs(t) / 60_000)
  const minDur = Math.min(...durs)
  const maxDur = Math.max(...durs)
  const durSpan = Math.max(10, maxDur - minDur)

  const hillWeight = hillPreference === 'flat' ? 1.85 : hillPreference === 'fast' ? 0.45 : 1.0

  return trips.map((trip) => {
    const durMin = durationMs(trip) / 60_000
    const hasRail = Boolean(
      trip.stops?.some((s) =>
        s.mode === 'SUBWAY' || s.mode === 'RAIL' || s.mode === 'TRAM' || s.mode === 'FERRY',
      ),
    )
    const crowding =
      trip.demandRank != null
        ? Math.round(Math.min(100, Math.max(5, trip.demandRank)))
        : fallbackCrowding(trip.depart, trip.mode, hasRail)

    // Physical & cognitive effort penalty (0..100, lower is better)
    let fatigue = 0
    if (trip.mode === 'transit') {
      const walkMin = trip.walk ?? 0
      const transfers = trip.transfers ?? 0
      const trafficStress = Math.max(0, ((trip.trafficFactor ?? 1) - 1) * 32)
      const waitStress = Math.min(18, (trip.wait ?? 0) * 0.9)
      const hillPenalty = (trip.elevation?.ascentMeters ?? 0) * 0.14 * hillWeight
      fatigue =
        walkMin * 1.4 +
        transfers * 11 +
        crowding * 0.28 +
        trafficStress +
        waitStress +
        hillPenalty
    } else if (trip.mode === 'bike') {
      const ascent = trip.elevation?.ascentMeters ?? 0
      const grade = trip.elevation?.maxGradePct ?? 0
      const distKm = (trip.distanceMeters ?? 0) / 1000
      fatigue = distKm * 2.2 + ascent * 0.36 * hillWeight + Math.max(0, grade - 3) * 4.2 * hillWeight
    } else if (trip.mode === 'foot') {
      const ascent = trip.elevation?.ascentMeters ?? 0
      const grade = trip.elevation?.maxGradePct ?? 0
      const distKm = (trip.distanceMeters ?? 0) / 1000
      fatigue = distKm * 6.5 + ascent * 0.42 * hillWeight + Math.max(0, grade - 4) * 3.8 * hillWeight
    } else {
      // Car driving stress increases heavily with traffic congestion & long trips
      const tf = trip.trafficFactor ?? 1
      fatigue = Math.max(0, (tf - 1) * 55) + durMin * 0.35
    }

    const energyScore = Math.round(Math.max(12, Math.min(99, 100 - fatigue)))
    const timeScore = Math.round(Math.max(10, Math.min(100, 100 - ((durMin - minDur) / durSpan) * 75)))

    // Composite Zaman + Enerji score
    const timeWeight = hillPreference === 'fast' ? 0.72 : hillPreference === 'flat' ? 0.42 : 0.56
    const timeEnergyScore = Math.round(timeScore * timeWeight + energyScore * (1 - timeWeight))

    return {
      ...trip,
      crowdingScore: crowding,
      energyScore,
      timeEnergyScore,
    }
  })
}

export function sortTrips(
  trips: TripCandidate[],
  sortBy: SortMode,
  hillPreference: HillPreference = 'balanced',
): TripCandidate[] {
  const scored = scoreCandidates(trips, hillPreference)
  return [...scored].sort((a, b) => {
    switch (sortBy) {
      case 'fastest':
        return durationMs(a) - durationMs(b) || (b.timeEnergyScore ?? 0) - (a.timeEnergyScore ?? 0)
      case 'energy':
        return (
          (b.energyScore ?? 0) - (a.energyScore ?? 0) ||
          (a.elevation?.ascentMeters ?? 0) - (b.elevation?.ascentMeters ?? 0) ||
          durationMs(a) - durationMs(b)
        )
      case 'calm':
        return (
          (a.crowdingScore ?? 50) - (b.crowdingScore ?? 50) ||
          (b.energyScore ?? 0) - (a.energyScore ?? 0) ||
          durationMs(a) - durationMs(b)
        )
      case 'transfers':
        return (
          (a.transfers ?? 0) - (b.transfers ?? 0) ||
          (a.walk ?? 0) - (b.walk ?? 0) ||
          durationMs(a) - durationMs(b)
        )
      case 'walk':
        return (
          (a.walk ?? 0) - (b.walk ?? 0) ||
          (a.elevation?.ascentMeters ?? 0) - (b.elevation?.ascentMeters ?? 0) ||
          durationMs(a) - durationMs(b)
        )
      default:
        // 'balanced': best Zaman & Enerji score first!
        return (
          (b.timeEnergyScore ?? 0) - (a.timeEnergyScore ?? 0) ||
          durationMs(a) - durationMs(b) ||
          a.arrive - b.arrive
        )
    }
  })
}
