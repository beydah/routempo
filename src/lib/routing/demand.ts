import DEMAND_PROFILES from './demand-data'

// IBB hourly validations, October 2024. Relative rank within this line only (0..100).
// https://data.ibb.gov.tr/dataset/hourly-public-transport-data-set
const clockFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul',
  hourCycle: 'h23',
  hour: '2-digit',
  weekday: 'short',
})

export function lineDemand(line: string | undefined, epochMs: number): number | null {
  if (typeof line !== 'string' || !Number.isFinite(epochMs) || Math.abs(epochMs) > 8.64e15) {
    return null
  }
  // Normalize e.g. "Metrobüs 34" -> "34", "55T" -> "55T"
  const cleaned = line.trim().toUpperCase().replace(/^METROB[ÜU]S\s+/, '')
  if (!Object.hasOwn(DEMAND_PROFILES, cleaned)) return null
  const fields = Object.fromEntries(
    clockFmt.formatToParts(epochMs).map((p) => [p.type, p.value]),
  )
  if (fields.weekday === 'Sat' || fields.weekday === 'Sun') return null
  return DEMAND_PROFILES[cleaned]?.[Number(fields.hour)] ?? null
}

/** Compute peak demand level (0..100) across all transit legs of a trip. */
export function tripPeakDemand(
  stops: { line: string; time: number }[] | undefined,
): number | null {
  if (!stops?.length) return null
  let max: number | null = null
  for (const s of stops) {
    const rank = lineDemand(s.line, s.time)
    if (rank !== null && (max === null || rank > max)) max = rank
  }
  return max
}
