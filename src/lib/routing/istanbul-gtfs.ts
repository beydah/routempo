import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { tripPeakDemand } from './demand'
import { foldTR, haversineMeters } from './backbone'
import { getLineVisual } from './line-colors'
import { MINUTE_MS } from './time'
import type {
  JourneyLeg,
  Place,
  TransitStopLeg,
  TransitVehicleKind,
  TripCandidate,
} from './types'

type CompactStop = [string, number, number] // [name, latE5, lonE5]
type CompactRoute = [string, string, number] // [shortCode, longName, modeInt]
type CompactPattern = [
  number, // routeIdx
  string, // headsign
  number[], // stopIdxs
  number[], // offsetsMin
  number[], // weekdayDeps
  number[] | null, // satDeps (null => weekdayDeps)
  number[] | null, // sunDeps (null => satDeps ?? weekdayDeps)
]

interface GtfsPayload {
  version: string
  stops: CompactStop[]
  routes: CompactRoute[]
  patterns: CompactPattern[]
}

const MODE_KINDS: TransitVehicleKind[] = [
  'BUS',
  'SUBWAY',
  'RAIL',
  'TRAM',
  'FERRY',
  'FUNICULAR',
]

interface GtfsIndex {
  version: string
  stops: CompactStop[]
  stopFolded: string[]
  routes: CompactRoute[]
  patterns: CompactPattern[]
  stopPatterns: Map<number, Array<[number, number]>> // stopIdx -> [patternIdx, pos]
  grid: Map<string, number[]> // spatial 0.005-deg buckets -> stopIdx[]
}

const GRID_STEP = 0.005 // ~550m lat x ~420m lon

const globalGtfs = globalThis as unknown as { __routempoGtfs?: GtfsIndex | null }

function cellKey(lat: number, lon: number): string {
  return `${Math.floor(lat / GRID_STEP)},${Math.floor(lon / GRID_STEP)}`
}

export function loadGtfsIndex(): GtfsIndex | null {
  if (globalGtfs.__routempoGtfs !== undefined) {
    return globalGtfs.__routempoGtfs
  }
  const filePath = path.join(
    process.cwd(),
    'src',
    'lib',
    'routing',
    'data',
    'istanbul-gtfs.json.gz',
  )
  try {
    const gz = fs.readFileSync(filePath)
    const raw = zlib.gunzipSync(gz).toString('utf-8')
    const data = JSON.parse(raw) as GtfsPayload

    const grid = new Map<string, number[]>()
    const stopFolded: string[] = new Array(data.stops.length)

    for (let i = 0; i < data.stops.length; i++) {
      const [name, latE5, lonE5] = data.stops[i]
      stopFolded[i] = foldTR(name)
      const k = cellKey(latE5 / 1e5, lonE5 / 1e5)
      const arr = grid.get(k)
      if (arr) arr.push(i)
      else grid.set(k, [i])
    }

    const stopPatterns = new Map<number, Array<[number, number]>>()
    for (let pIdx = 0; pIdx < data.patterns.length; pIdx++) {
      const stops = data.patterns[pIdx][2]
      for (let pos = 0; pos < stops.length; pos++) {
        const sIdx = stops[pos]
        const arr = stopPatterns.get(sIdx)
        if (arr) arr.push([pIdx, pos])
        else stopPatterns.set(sIdx, [[pIdx, pos]])
      }
    }

    const index: GtfsIndex = {
      version: data.version,
      stops: data.stops,
      stopFolded,
      routes: data.routes,
      patterns: data.patterns,
      stopPatterns,
      grid,
    }
    globalGtfs.__routempoGtfs = index
    return index
  } catch {
    globalGtfs.__routempoGtfs = null
    return null
  }
}

export function getGtfsStats(): { stops: number; routes: number; patterns: number } | undefined {
  const idx = loadGtfsIndex()
  if (!idx) return undefined
  return {
    stops: idx.stops.length,
    routes: idx.routes.length,
    patterns: idx.patterns.length,
  }
}

function nearbyStops(
  idx: GtfsIndex,
  lat: number,
  lon: number,
  maxMeters: number,
  maxCount: number,
): Array<{ stopIdx: number; distM: number; walkMin: number }> {
  const cellRadius = Math.max(1, Math.ceil(maxMeters / 420))
  const cLat = Math.floor(lat / GRID_STEP)
  const cLon = Math.floor(lon / GRID_STEP)
  const hits: Array<{ stopIdx: number; distM: number; walkMin: number }> = []
  const origin = { lat, lon }

  for (let dLat = -cellRadius; dLat <= cellRadius; dLat++) {
    for (let dLon = -cellRadius; dLon <= cellRadius; dLon++) {
      const bucket = idx.grid.get(`${cLat + dLat},${cLon + dLon}`)
      if (!bucket) continue
      for (const sIdx of bucket) {
        const st = idx.stops[sIdx]
        const d = haversineMeters(origin, { lat: st[1] / 1e5, lon: st[2] / 1e5 })
        if (d <= maxMeters) {
          const walkMin = Math.max(1, Math.round((d * 1.25) / 75))
          hits.push({ stopIdx: sIdx, distM: Math.round(d), walkMin })
        }
      }
    }
  }
  hits.sort((a, b) => a.distM - b.distM)
  return hits.slice(0, maxCount)
}

/** Search real Istanbul stops directly from the official IBB GTFS stop table. */
export function searchGtfsStops(query: string, limit = 5): Place[] {
  const idx = loadGtfsIndex()
  if (!idx) return []
  const q = foldTR(query)
  if (q.length < 3) return []

  const scored: Array<[number, number]> = []
  const seenCoords = new Set<string>()
  for (let i = 0; i < idx.stopFolded.length; i++) {
    const f = idx.stopFolded[i]
    let rank = 9
    if (f === q) rank = 0
    else if (f.startsWith(q)) rank = 1
    else if (f.includes(q)) rank = 2
    else continue

    const [, latE5, lonE5] = idx.stops[i]
    const geoKey = `${Math.round(latE5 / 150)},${Math.round(lonE5 / 150)}`
    if (seenCoords.has(geoKey)) continue
    seenCoords.add(geoKey)
    scored.push([rank, i])
    if (scored.length >= 40) break
  }

  scored.sort((a, b) => a[0] - b[0] || idx.stops[a[1]][0].length - idx.stops[b[1]][0].length)
  return scored.slice(0, limit).map(([, sIdx]) => {
    const [name, latE5, lonE5] = idx.stops[sIdx]
    return {
      name: `${name} Durağı, İstanbul`,
      short: name,
      subtitle: 'İBB Durak · İstanbul',
      lat: latE5 / 1e5,
      lon: lonE5 / 1e5,
      source: 'ibb' as const,
    }
  })
}

const istDayFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function istanbulDayInfo(epochMs: number): {
  dayType: 'w' | 's' | 'u'
  minuteOfDay: number
  midnightMs: number
} {
  const parts = Object.fromEntries(
    istDayFmt.formatToParts(epochMs).map((p) => [p.type, p.value]),
  )
  const hour = Number(parts.hour)
  const minute = Number(parts.minute)
  const minuteOfDay = hour * 60 + minute
  const dayType = parts.weekday === 'Sat' ? 's' : parts.weekday === 'Sun' ? 'u' : 'w'
  const midnightMs = epochMs - minuteOfDay * MINUTE_MS
  return { dayType, minuteOfDay, midnightMs }
}

function getPatternDepartures(p: CompactPattern, dayType: 'w' | 's' | 'u'): number[] {
  const w = p[4]
  const s = p[5] ?? w
  const u = p[6] ?? s
  const chosen = dayType === 'w' ? w : dayType === 's' ? s : u
  return chosen.length ? chosen : w.length ? w : s.length ? s : u
}

/** Binary search for smallest value >= target in a sorted ascending array. */
function lowerBound(arr: number[], target: number): number {
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (arr[mid] < target) lo = mid + 1
    else hi = mid
  }
  return lo < arr.length ? arr[lo] : -1
}

interface ParentStep {
  kind: 'ride' | 'transfer'
  fromStop: number
  toStop: number
  departMin: number
  arriveMin: number
  patternIdx?: number
  boardPos?: number
  alightPos?: number
  walkMin?: number
  distM?: number
}

interface RawJourney {
  departMin: number
  arriveMin: number
  originWalkMin: number
  originDistM: number
  destWalkMin: number
  destDistM: number
  originStop: number
  destStop: number
  steps: ParentStep[]
}

function runRaptorAt(
  idx: GtfsIndex,
  originStops: Array<{ stopIdx: number; distM: number; walkMin: number }>,
  destMap: Map<number, { distM: number; walkMin: number }>,
  depMinOfDay: number,
  dayType: 'w' | 's' | 'u',
  maxRounds: number,
  maxWalkMin: number,
): RawJourney[] {
  const MAX_JOURNEY_MIN = 165
  const horizonMin = depMinOfDay + MAX_JOURNEY_MIN

  // Round-indexed best arrival minute per stop & parent backpointer
  const bestByRound: Map<number, number>[] = []
  const parentByRound: Map<number, ParentStep>[] = []
  const overallBest = new Map<number, number>()

  // Round 0: walk from origin to nearby stops
  const r0 = new Map<number, number>()
  const originLookup = new Map<number, { distM: number; walkMin: number }>()
  for (const o of originStops) {
    if (o.walkMin > maxWalkMin) continue
    const arr = depMinOfDay + o.walkMin
    r0.set(o.stopIdx, arr)
    overallBest.set(o.stopIdx, arr)
    originLookup.set(o.stopIdx, { distM: o.distM, walkMin: o.walkMin })
  }
  bestByRound.push(r0)
  parentByRound.push(new Map())

  // Collect best direct (round 1) & transfer (round 2/3) journey per unique line combination
  const bestBySig = new Map<string, RawJourney>()

  let markedStops = new Set<number>(r0.keys())

  for (let round = 1; round <= maxRounds; round++) {
    if (!markedStops.size) break
    const curBest = new Map<number, number>()
    const curParent = new Map<number, ParentStep>()
    const nextMarked = new Set<number>()

    // 1. Gather unique (patternIdx -> earliest marked position in pattern)
    const activePatterns = new Map<number, number>()
    for (const sIdx of markedStops) {
      const list = idx.stopPatterns.get(sIdx)
      if (!list) continue
      for (const [pIdx, pos] of list) {
        const prevPos = activePatterns.get(pIdx)
        if (prevPos === undefined || pos < prevPos) {
          activePatterns.set(pIdx, pos)
        }
      }
    }

    const prevRoundBest = bestByRound[round - 1]
    const prevBestAt = (s: number) => prevRoundBest.get(s)

    // 2. Scan every active pattern once
    for (const [pIdx, startPos] of activePatterns) {
      const pat = idx.patterns[pIdx]
      const stops = pat[2]
      const offsets = pat[3]
      const deps = getPatternDepartures(pat, dayType)
      if (!deps.length) continue

      let boardedTripDep = -1
      let boardPos = -1
      let boardStop = -1
      let boardMin = -1

      for (let pos = startPos; pos < stops.length; pos++) {
        const sIdx = stops[pos]
        const stopOff = offsets[pos]

        // Can we alight at sIdx?
        if (boardedTripDep >= 0 && pos > boardPos) {
          const arrMin = boardedTripDep + stopOff
          if (arrMin <= horizonMin) {
            // If this stop is near destination, record candidate directly (even if another line beat it by 1 min!)
            const destHit = destMap.get(sIdx)
            if (destHit && round <= maxRounds) {
              const totalArr = arrMin + destHit.walkMin
              // Reconstruct chain cleanly
              const chain: ParentStep[] = [
                {
                  kind: 'ride',
                  fromStop: boardStop,
                  toStop: sIdx,
                  departMin: boardMin,
                  arriveMin: arrMin,
                  patternIdx: pIdx,
                  boardPos,
                  alightPos: pos,
                },
              ]
              let walkCursorStop = boardStop
              let validChain = true
              let totalWalk = destHit.walkMin
              for (let r = round - 1; r >= 1; r--) {
                let pStep = parentByRound[r].get(walkCursorStop)
                if (!pStep) {
                  validChain = false
                  break
                }
                if (pStep.kind === 'transfer') {
                  chain.unshift(pStep)
                  totalWalk += pStep.walkMin ?? 0
                  walkCursorStop = pStep.fromStop
                  pStep = parentByRound[r].get(walkCursorStop)
                  if (!pStep) {
                    validChain = false
                    break
                  }
                }
                chain.unshift(pStep)
                walkCursorStop = pStep.fromStop
              }
              const origHit = originLookup.get(walkCursorStop)
              if (validChain && origHit) {
                totalWalk += origHit.walkMin
                if (totalWalk <= maxWalkMin) {
                  const firstRide = chain[0]
                  const sig = chain
                    .filter((c) => c.kind === 'ride')
                    .map((c) => idx.routes[idx.patterns[c.patternIdx!][0]][0])
                    .join('>')
                  // Keep fastest / shortest-walk alighting stop per unique line combination
                  const sigKey = `${round}:${sig}`
                  const candidate: RawJourney = {
                    departMin: Math.max(depMinOfDay, firstRide.departMin - origHit.walkMin),
                    arriveMin: totalArr,
                    originWalkMin: origHit.walkMin,
                    originDistM: origHit.distM,
                    destWalkMin: destHit.walkMin,
                    destDistM: destHit.distM,
                    originStop: walkCursorStop,
                    destStop: sIdx,
                    steps: chain,
                  }
                  const prevBest = bestBySig.get(sigKey)
                  if (
                    !prevBest ||
                    candidate.arriveMin < prevBest.arriveMin ||
                    (candidate.arriveMin === prevBest.arriveMin &&
                      candidate.destWalkMin < prevBest.destWalkMin)
                  ) {
                    bestBySig.set(sigKey, candidate)
                  }
                }
              }
            }

            // Update stop label for subsequent transfer rounds
            const existing = overallBest.get(sIdx)
            if (existing === undefined || arrMin < existing) {
              overallBest.set(sIdx, arrMin)
              curBest.set(sIdx, arrMin)
              curParent.set(sIdx, {
                kind: 'ride',
                fromStop: boardStop,
                toStop: sIdx,
                departMin: boardMin,
                arriveMin: arrMin,
                patternIdx: pIdx,
                boardPos,
                alightPos: pos,
              })
              nextMarked.add(sIdx)
            }
          }
        }

        // Can we board an earlier trip of this pattern at sIdx?
        const prevArr = prevBestAt(sIdx)
        if (prevArr !== undefined) {
          const minBoardTime = round === 1 ? prevArr : prevArr + 3 // 3-min transfer buffer
          const neededStart = minBoardTime - stopOff
          const nextDep = lowerBound(deps, neededStart)
          if (nextDep >= 0 && nextDep + stopOff <= depMinOfDay + 75) {
            if (boardedTripDep < 0 || nextDep < boardedTripDep) {
              boardedTripDep = nextDep
              boardPos = pos
              boardStop = sIdx
              boardMin = nextDep + stopOff
            }
          }
        }
      }
    }

    // 3. Relax short walking transfers (<= 360m) for next round, capped to top fastest improved stops
    if (round < maxRounds && nextMarked.size > 0) {
      const candidates = [...nextMarked]
        .map((s) => [s, curBest.get(s) ?? Infinity] as const)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 320)

      for (const [fromStop, arrMin] of candidates) {
        const [, latE5, lonE5] = idx.stops[fromStop]
        const near = nearbyStops(idx, latE5 / 1e5, lonE5 / 1e5, 360, 10)
        for (const nb of near) {
          if (nb.stopIdx === fromStop) continue
          const trArr = arrMin + nb.walkMin
          if (trArr > horizonMin) continue
          const existing = overallBest.get(nb.stopIdx)
          if (existing === undefined || trArr < existing) {
            overallBest.set(nb.stopIdx, trArr)
            curBest.set(nb.stopIdx, trArr)
            curParent.set(nb.stopIdx, {
              kind: 'transfer',
              fromStop,
              toStop: nb.stopIdx,
              departMin: arrMin,
              arriveMin: trArr,
              walkMin: nb.walkMin,
              distM: nb.distM,
            })
            nextMarked.add(nb.stopIdx)
          }
        }
      }
    }

    bestByRound.push(curBest)
    parentByRound.push(curParent)
    markedStops = nextMarked

    // Early exit: if we already have >= 3 solid direct/1-transfer options on round 2, no need for slow round 3
    if (round >= 2 && bestBySig.size >= 3) break
  }

  const foundJourneys = [...bestBySig.values()]
  foundJourneys.sort((a, b) => a.arriveMin - b.arriveMin || a.steps.length - b.steps.length)
  return foundJourneys.slice(0, 4)
}

function materializeJourney(
  idx: GtfsIndex,
  j: RawJourney,
  midnightMs: number,
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
): TripCandidate | null {
  const legs: JourneyLeg[] = []
  const stops: TransitStopLeg[] = []
  const allPath: [number, number][] = [[from.lat, from.lon]]

  const departMs = midnightMs + j.departMin * MINUTE_MS
  const arriveMs = midnightMs + j.arriveMin * MINUTE_MS
  if (arriveMs <= departMs) return null

  const firstStop = idx.stops[j.originStop]
  const firstStopPt: [number, number] = [firstStop[1] / 1e5, firstStop[2] / 1e5]

  // Access walk leg
  legs.push({
    mode: 'WALK',
    line: 'WALK',
    from: 'START',
    to: firstStop[0],
    start: departMs,
    end: departMs + j.originWalkMin * MINUTE_MS,
    duration: j.originWalkMin * 60,
    distanceMeters: j.originDistM,
    realTime: false,
    path: [
      [from.lat, from.lon],
      firstStopPt,
    ],
  })
  allPath.push(firstStopPt)

  let walkMinTotal = j.originWalkMin + j.destWalkMin

  for (const step of j.steps) {
    if (step.kind === 'transfer') {
      const stA = idx.stops[step.fromStop]
      const stB = idx.stops[step.toStop]
      const wMin = step.walkMin ?? 3
      walkMinTotal += wMin
      const pA: [number, number] = [stA[1] / 1e5, stA[2] / 1e5]
      const pB: [number, number] = [stB[1] / 1e5, stB[2] / 1e5]
      legs.push({
        mode: 'TRANSFER',
        line: 'TRANSFER',
        from: stA[0],
        to: stB[0],
        start: midnightMs + step.departMin * MINUTE_MS,
        end: midnightMs + step.arriveMin * MINUTE_MS,
        duration: wMin * 60,
        distanceMeters: step.distM,
        realTime: false,
        path: [pA, pB],
      })
      allPath.push(pB)
      continue
    }

    const pat = idx.patterns[step.patternIdx!]
    const route = idx.routes[pat[0]]
    const lineCode = route[0]
    const lineName = route[1]
    const vKind = MODE_KINDS[route[2]] ?? 'BUS'
    const visual = getLineVisual(lineCode, vKind)

    const patStops = pat[2]
    const bPos = step.boardPos!
    const aPos = step.alightPos!
    const segPath: [number, number][] = []
    for (let k = bPos; k <= aPos; k++) {
      const st = idx.stops[patStops[k]]
      const pt: [number, number] = [st[1] / 1e5, st[2] / 1e5]
      segPath.push(pt)
      allPath.push(pt)
    }

    const fromName = idx.stops[step.fromStop][0]
    const toName = idx.stops[step.toStop][0]
    const lStart = midnightMs + step.departMin * MINUTE_MS
    const lEnd = midnightMs + step.arriveMin * MINUTE_MS
    const durSec = Math.max(60, Math.round((lEnd - lStart) / 1000))
    const stopCount = Math.max(1, aPos - bPos)

    legs.push({
      mode: vKind,
      line: lineCode,
      lineName,
      color: visual.bg,
      textColor: visual.fg,
      headsign: pat[1],
      from: fromName,
      to: toName,
      start: lStart,
      end: lEnd,
      duration: durSec,
      stopCount,
      realTime: false,
      path: segPath,
    })

    stops.push({
      mode: vKind,
      line: lineCode,
      lineName,
      color: visual.bg,
      textColor: visual.fg,
      headsign: pat[1],
      from: fromName,
      to: toName,
      time: lStart,
      arrival: lEnd,
      stopCount,
      realTime: false,
    })
  }

  // Egress walk leg
  const lastStop = idx.stops[j.destStop]
  const lastStopPt: [number, number] = [lastStop[1] / 1e5, lastStop[2] / 1e5]
  legs.push({
    mode: 'WALK',
    line: 'WALK',
    from: lastStop[0],
    to: 'END',
    start: arriveMs - j.destWalkMin * MINUTE_MS,
    end: arriveMs,
    duration: j.destWalkMin * 60,
    distanceMeters: j.destDistM,
    realTime: false,
    path: [lastStopPt, [to.lat, to.lon]],
  })
  allPath.push([to.lat, to.lon])

  if (!stops.length) return null

  let activeMs = 0
  for (const l of legs) activeMs += l.duration * 1000
  const wait = Math.max(0, Math.round((arriveMs - departMs - activeMs) / MINUTE_MS))

  return {
    mode: 'transit',
    source: 'ibb-gtfs',
    estimated: false,
    realTime: false,
    depart: departMs,
    arrive: arriveMs,
    path: allPath,
    legs,
    stops,
    transfers: Math.max(0, stops.length - 1),
    walk: walkMinTotal,
    wait,
    detail: stops.map((s) => s.line).join(' → '),
    demandRank: tripPeakDemand(stops),
  }
}

export function planIstanbulGtfs(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  start: number,
  end: number,
  { vehicles = Infinity, walk = Infinity }: { vehicles?: number; walk?: number } = {},
): TripCandidate[] {
  const idx = loadGtfsIndex()
  if (!idx) return []
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return []
  if (haversineMeters(from, to) < 300) return []

  const maxWalkMin = Number.isFinite(walk) ? walk : 35
  const searchRadius = Math.min(1100, Math.max(650, maxWalkMin * 65))

  let originStops = nearbyStops(idx, from.lat, from.lon, searchRadius, 28)
  if (originStops.length < 4) {
    originStops = nearbyStops(idx, from.lat, from.lon, 1800, 20)
  }
  let destStops = nearbyStops(idx, to.lat, to.lon, searchRadius, 28)
  if (destStops.length < 4) {
    destStops = nearbyStops(idx, to.lat, to.lon, 1800, 20)
  }
  if (!originStops.length || !destStops.length) return []

  const destMap = new Map<number, { distM: number; walkMin: number }>()
  for (const d of destStops) destMap.set(d.stopIdx, { distM: d.distM, walkMin: d.walkMin })

  const maxRounds = Number.isFinite(vehicles) ? Math.min(3, Math.max(1, vehicles)) : 2

  // Sample departure slots evenly across [start, end] (up to 6 slots for fast <120ms total execution)
  const spanMin = Math.max(0, Math.round((end - start) / MINUTE_MS))
  const slotCount = spanMin <= 15 ? 1 : spanMin <= 60 ? 4 : 6
  const departSlots: number[] = []
  for (let i = 0; i < slotCount; i++) {
    const t =
      slotCount === 1
        ? start
        : i === slotCount - 1
          ? end
          : start + Math.round(((end - start) * i) / (slotCount - 1) / (5 * MINUTE_MS)) * 5 * MINUTE_MS
    if (!departSlots.includes(t)) departSlots.push(t)
  }

  const results: TripCandidate[] = []
  for (const depMs of departSlots) {
    const info = istanbulDayInfo(depMs)
    const rawJourneys = runRaptorAt(
      idx,
      originStops,
      destMap,
      info.minuteOfDay,
      info.dayType,
      maxRounds,
      maxWalkMin,
    )
    for (const rj of rawJourneys) {
      const trip = materializeJourney(idx, rj, info.midnightMs, from, to)
      if (!trip) continue
      if (trip.depart < start || trip.depart > end) continue
      if ((trip.stops?.length ?? 0) > vehicles) continue
      if ((trip.walk ?? Infinity) > maxWalkMin) continue
      results.push(trip)
    }
  }

  return results
}
