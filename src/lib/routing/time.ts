export const MINUTE_MS = 60_000
const ISTANBUL_OFFSET_MS = 180 * MINUTE_MS
const DAY_MS = 86_400_000

/** ISO-like string shifted to Europe/Istanbul (UTC+3, permanent year-round). */
export function localIso(ms: number): string {
  return new Date(ms + ISTANBUL_OFFSET_MS).toISOString()
}

/** YYYY-MM-DD in Europe/Istanbul */
export function istanbulDay(ms: number): string {
  return localIso(ms).slice(0, 10)
}

/** HH:MM in Europe/Istanbul */
export function istanbulClock(ms: number): string {
  return localIso(ms).slice(11, 16)
}

export interface WindowInput {
  date: string
  start: string
  end: string
  lo?: string
  hi?: string
}

export interface ResolvedWindow {
  start: number
  end: number
  lo: number
  hi: number
}

export function windowFor(
  { date, start, end, lo, hi }: WindowInput,
  now = Date.now(),
): ResolvedWindow {
  const parseTime = (s?: string) =>
    s && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
      ? Date.parse(`${date}T${s}:00+03:00`)
      : NaN

  const first = parseTime(start)
  let last = parseTime(end)
  if (!Number.isFinite(first + last) || istanbulDay(first) !== date) {
    throw new Error('invalid')
  }
  if (first < now) throw new Error('past')
  if (last < first) last += DAY_MS
  if (last - first > 360 * MINUTE_MS) throw new Error('range')

  const arrive = (value: string | undefined, fallback: number) => {
    if (!value) return fallback
    const ts = parseTime(value)
    return ts < first && first - ts > 12 * 60 * MINUTE_MS ? ts + DAY_MS : ts
  }

  const from = arrive(lo, first)
  const to = arrive(hi, Infinity)
  if (!(to >= Math.max(first, from))) throw new Error('arrival')
  return { start: first, end: last, lo: Math.max(first, from), hi: to }
}

/** Round up a timestamp to the next N-minute mark (default 15 min) with buffer. */
export function nextSlot(now = Date.now(), stepMin = 15, minBufferMin = 5): number {
  const base = now + minBufferMin * MINUTE_MS
  const stepMs = stepMin * MINUTE_MS
  return Math.ceil(base / stepMs) * stepMs
}

export function formatDuration(ms: number, lang: 'tr' | 'en' = 'tr'): string {
  const totalMin = Math.max(1, Math.round(ms / MINUTE_MS))
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  if (lang === 'en') {
    if (!h) return `${m} min`
    return m ? `${h}h ${m}m` : `${h}h`
  }
  if (!h) return `${m} dk`
  return m ? `${h} sa ${m} dk` : `${h} sa`
}
