import type { TripCandidate } from './types'

const timestamp = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8.64e15
export const durationMs = (c: TripCandidate) => c.arrive - c.depart

const compare = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0)

export const orderTrips = (a: TripCandidate, b: TripCandidate) =>
  a.arrive - b.arrive ||
  durationMs(a) - durationMs(b) ||
  compare(a.mode, b.mode) ||
  compare(String(a.id ?? ''), String(b.id ?? '')) ||
  compare(a.detail ?? '', b.detail ?? '') ||
  compare(a.walk ?? Infinity, b.walk ?? Infinity) ||
  compare(JSON.stringify(a.stops ?? []), JSON.stringify(b.stops ?? []))

export function validateWindow(start: number, end: number, now = Date.now()): void {
  if (![start, end, now].every(timestamp) || start < now || end < start) {
    throw new RangeError('Invalid departure window')
  }
}

function validCandidate(c: TripCandidate | null | undefined, start: number): c is TripCandidate {
  return Boolean(
    c &&
      timestamp(c.depart) &&
      timestamp(c.arrive) &&
      c.depart >= start &&
      c.arrive > c.depart &&
      ['car', 'bike', 'foot', 'transit'].includes(c.mode),
  )
}

export interface FilterConstraints {
  start: number
  end: number
  lo?: number
  hi?: number
  vehicles?: number
  walk?: number
}

export function filterTrips(
  rows: TripCandidate[],
  {
    start,
    end,
    lo = start,
    hi = Infinity,
    vehicles = Infinity,
    walk = Infinity,
  }: FilterConstraints,
): { matches: TripCandidate[]; near: TripCandidate[] } {
  validateWindow(start, end, 0)
  if (
    !timestamp(lo) ||
    !(hi === Infinity || timestamp(hi)) ||
    lo > hi ||
    !(vehicles === Infinity || (Number.isSafeInteger(vehicles) && vehicles >= 1)) ||
    !(walk === Infinity || (Number.isFinite(walk) && walk >= 0))
  ) {
    throw new RangeError('Invalid trip constraints')
  }

  const matches: TripCandidate[] = []
  const near: TripCandidate[] = []
  const seen = new Set<string>()
  const deviation = (c: TripCandidate) => Math.max(0, lo - c.arrive, c.arrive - hi)

  for (let c of rows) {
    if (!validCandidate(c, start) || c.depart > end) continue
    if (c.mode === 'transit') {
      const count = Array.isArray(c.stops) ? c.stops.length : 0
      if (!count || count > vehicles || !Number.isFinite(c.walk) || (c.walk ?? -1) < 0 || (c.walk ?? Infinity) > walk) {
        continue
      }
    } else if (c.arrive < lo) {
      const shift = Math.min(end - c.depart, lo - c.arrive)
      if (shift) c = { ...c, depart: c.depart + shift, arrive: c.arrive + shift }
    }

    const key = JSON.stringify([
      c.mode,
      Math.round(c.depart / 60_000),
      Math.round(c.arrive / 60_000),
      c.detail,
      c.walk,
    ])
    if (seen.has(key)) continue
    seen.add(key)
    ;(deviation(c) === 0 ? matches : near).push(c)
  }

  matches.sort(orderTrips)
  near.sort((a, b) => deviation(a) - deviation(b) || orderTrips(a, b))
  return { matches, near: near.slice(0, 3) }
}

export interface OptimizeResult {
  baseline: TripCandidate | null
  earliest: TripCandidate | null
  shortest: TripCandidate | null
  balanced: TripCandidate | null
  frontier: TripCandidate[]
}

export function optimize(candidates: TripCandidate[], earliest: number): OptimizeResult {
  if (!timestamp(earliest)) throw new RangeError('Invalid earliest departure')
  const rows = candidates.filter((c) => validCandidate(c, earliest)).sort(orderTrips)
  const baseline = rows.find((c) => c.depart === earliest) ?? null

  const frontier: TripCandidate[] = []
  for (const c of rows) {
    const prev = frontier.at(-1)
    if (!prev || durationMs(c) < durationMs(prev)) frontier.push(c)
  }

  const first = frontier[0] ?? null
  const shortest = frontier.at(-1) ?? null
  let balanced: TripCandidate | null = null
  let best = Infinity

  const maxDuration = rows.reduce((max, c) => Math.max(max, durationMs(c)), 0)
  const lastRow = rows.at(-1)

  if (first && shortest && lastRow) {
    for (const c of frontier) {
      const arrivalScore = (c.arrive - first.arrive) / Math.max(1, lastRow.arrive - first.arrive)
      const durationScore =
        (durationMs(c) - durationMs(shortest)) / Math.max(1, maxDuration - durationMs(shortest))
      const score = 0.5 * arrivalScore + 0.5 * durationScore
      if (score < best) {
        balanced = c
        best = score
      }
    }
  }

  return { baseline, earliest: first, shortest, balanced, frontier }
}
