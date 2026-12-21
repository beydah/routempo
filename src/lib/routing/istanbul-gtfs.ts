import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { foldTR, haversineMeters } from './backbone'
import { tripPeakDemand } from './demand'
import { interpolatedSpeed } from './history'
import { getLineVisual } from './line-colors'
import { MINUTE_MS } from './time'
import type {
  IntermediateStop,
  JourneyLeg,
  Place,
  TransitStopLeg,
  TransitSubMode,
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
  number[] | null, // satDeps
  number[] | null, // sunDeps
]

interface GtfsPayload {
  version: string
  stops: CompactStop[]
  routes: CompactRoute[]
  patterns: CompactPattern[]
}

const MODE_KINDS: TransitSubMode[] = [
  'BUS',
  'SUBWAY',
  'RAIL',
  'TRAM',
  'FERRY',
  'FUNICULAR',
  'METROBUS',
  'MINIBUS',
]

// Modes that share mixed street traffic with cars (subject to road congestion delays)
const MIXED_TRAFFIC_MODES = new Set<TransitSubMode>(['BUS', 'MINIBUS'])

// Dedicated right-of-way modes (immune to street car traffic!)
const RAPID_TRANSIT_MODES = new Set<TransitSubMode>([
  'SUBWAY',
  'RAIL',
  'TRAM',
  'METROBUS',
  'FERRY',
  'FUNICULAR',
])

interface GtfsIndex {
  version: string
  stops: CompactStop[]
  stopFolded: string[]
  routes: CompactRoute[]
  patterns: CompactPattern[]
  stopPatterns: Map<number, Array<[number, number]>>
  grid: Map<string, number[]>
}

const GRID_STEP = 0.005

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
      subtitle: 'Durak · İstanbul',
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

/** Road congestion multiplier (>= 1.0) at a given timestamp using live factor blended with IBB hourly curve. */
export function roadCongestionFactor(epochMs: number, liveTrafficFactor?: number): number {
  const spd = interpolatedSpeed(epochMs)
  const ibbFactor = Math.min(2.1, Math.max(1.0, 36.0 / Math.max(12, spd.kmh)))
  if (liveTrafficFactor && Number.isFinite(liveTrafficFactor) && liveTrafficFactor >= 1.0) {
    // Blend 65% live Google corridor traffic + 35% IBB time-of-day wave so departure window still varies naturally
    return Number(Math.min(2.3, 0.65 * liveTrafficFactor + 0.35 * ibbFactor).toFixed(2))
  }
  return Number(ibbFactor.toFixed(2))
}

function getPatternDepartures(p: CompactPattern, dayType: 'w' | 's' | 'u'): number[] {
  const w = p[4]
  const s = p[5] ?? w
  const u = p[6] ?? s
  const chosen = dayType === 'w' ? w : dayType === 's' ? s : u
  return chosen.length ? chosen : w.length ? w : s.length ? s : u
}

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
  trafficDelayMin?: number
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
  tag?: string
}

function runRaptorAt(
  idx: GtfsIndex,
  originStops: Array<{ stopIdx: number; distM: number; walkMin: number }>,
  destMap: Map<number, { distM: number; walkMin: number }>,
  depMinOfDay: number,
  dayType: 'w' | 's' | 'u',
  maxRounds: number,
  maxWalkMin: number,
  allowedModes: Set<TransitSubMode>,
  busTrafficFactor: number,
  preferRailFirst = false,
): RawJourney[] {
  const MAX_JOURNEY_MIN = 165
  const horizonMin = depMinOfDay + MAX_JOURNEY_MIN

  const bestByRound: Map<number, number>[] = []
  const parentByRound: Map<number, ParentStep>[] = []
  const overallBest = new Map<number, number>()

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

  const bestBySig = new Map<string, RawJourney>()
  let markedStops = new Set<number>(r0.keys())

  for (let round = 1; round <= maxRounds; round++) {
    if (!markedStops.size) break
    const curBest = new Map<number, number>()
    const curParent = new Map<number, ParentStep>()
    const nextMarked = new Set<number>()

    const activePatterns = new Map<number, number>()
    for (const sIdx of markedStops) {
      const list = idx.stopPatterns.get(sIdx)
      if (!list) continue
      for (const [pIdx, pos] of list) {
        const routeMode = MODE_KINDS[idx.routes[idx.patterns[pIdx][0]][2]] ?? 'BUS'
        if (!allowedModes.has(routeMode)) continue
        // In rail-first diversity pass, round 1 & 2 prefer rapid rail/tram/ferry so M2 -> T5 -> 99A / M2 -> M7 -> TM13 surface!
        if (preferRailFirst && round <= 2 && maxRounds >= 3 && !RAPID_TRANSIT_MODES.has(routeMode)) {
          continue
        }
        if (preferRailFirst && round === 1 && !RAPID_TRANSIT_MODES.has(routeMode)) continue
        const prevPos = activePatterns.get(pIdx)
        if (prevPos === undefined || pos < prevPos) {
          activePatterns.set(pIdx, pos)
        }
      }
    }

    const prevRoundBest = bestByRound[round - 1]
    const prevBestAt = (s: number) => prevRoundBest.get(s)

    for (const [pIdx, startPos] of activePatterns) {
      const pat = idx.patterns[pIdx]
      const route = idx.routes[pat[0]]
      const routeMode = MODE_KINDS[route[2]] ?? 'BUS'
      const isMixedRoad = MIXED_TRAFFIC_MODES.has(routeMode)
      // Surface buses & minibuses suffer ~75% of car congestion ratio above 1.0 (they share lanes & signals)
      const legTrafficScale = isMixedRoad
        ? 1 + Math.max(0, busTrafficFactor - 1) * 0.78
        : 1.0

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

        if (boardedTripDep >= 0 && pos > boardPos) {
          const baseRideMin = Math.max(1, stopOff - offsets[boardPos])
          const scaledRideMin = Math.max(1, Math.round(baseRideMin * legTrafficScale))
          const trafficDelayMin = Math.max(0, scaledRideMin - baseRideMin)
          const arrMin = boardMin + scaledRideMin

          if (arrMin <= horizonMin) {
            const destHit = destMap.get(sIdx)
            if (destHit && round <= maxRounds) {
              const totalArr = arrMin + destHit.walkMin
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
                  trafficDelayMin,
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
                const rideSteps = chain.filter((c) => c.kind === 'ride')
                const rideLines = rideSteps.map((c) => idx.routes[idx.patterns[c.patternIdx!][0]][0])
                const uniqueLines = new Set(rideLines).size === rideLines.length
                // Avoid silly 1-stop bus-to-bus hops on multi-leg trips (allow 1-stop only for rail/funicular/ferry!)
                const hasSillyShortBusHop =
                  rideSteps.length > 1 &&
                  rideSteps.some((rs) => {
                    const rm = MODE_KINDS[idx.routes[idx.patterns[rs.patternIdx!][0]][2]] ?? 'BUS'
                    const stopsRidden = (rs.alightPos ?? 0) - (rs.boardPos ?? 0)
                    return MIXED_TRAFFIC_MODES.has(rm) && stopsRidden <= 2
                  })

                if (totalWalk <= maxWalkMin && uniqueLines && !hasSillyShortBusHop) {
                  const firstRide = chain[0]
                  const sigKey = rideLines.join('>')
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
                    tag: preferRailFirst ? 'rail-hybrid' : round === 1 ? 'direct' : undefined,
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
                trafficDelayMin,
              })
              nextMarked.add(sIdx)
            }
          }
        }

        const prevArr = prevBestAt(sIdx)
        if (prevArr !== undefined) {
          const minBoardTime = round === 1 ? prevArr : prevArr + 3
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

    if (round < maxRounds && nextMarked.size > 0) {
      const candidates = [...nextMarked]
        .map((s) => [s, curBest.get(s) ?? Infinity] as const)
        .sort((a, b) => a[1] - b[1])
        .slice(0, preferRailFirst ? 260 : 340)

      for (const [fromStop, arrMin] of candidates) {
        const [, latE5, lonE5] = idx.stops[fromStop]
        const pStep = curParent.get(fromStop)
        const fromRapid =
          pStep?.kind === 'ride' &&
          RAPID_TRANSIT_MODES.has(MODE_KINDS[idx.routes[idx.patterns[pStep.patternIdx!][0]][2]] ?? 'BUS')
        // Bridge major rail/tram/ferry hubs cleanly (e.g. M2 Haliç <-> T5 Küçükpazar, M2 Taksim <-> F1)
        const transferRadius = fromRapid ? 620 : 420
        const near = nearbyStops(idx, latE5 / 1e5, lonE5 / 1e5, transferRadius, 14)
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
  }

  // Prune redundant multi-leg trips that start/end with a line already offering a faster direct ride
  const directBest = new Map<string, number>()
  for (const [sig, j] of bestBySig) {
    if (!sig.includes('>')) directBest.set(sig, j.arriveMin)
  }
  const found = [...bestBySig.entries()]
    .filter(([sig, j]) => {
      if (!sig.includes('>')) return true
      const parts = sig.split('>')
      return !parts.some((line) => {
        const dArr = directBest.get(line)
        return dArr !== undefined && j.arriveMin >= dArr - 1
      })
    })
    .map(([, j]) => j)
  found.sort((a, b) => a.arriveMin - b.arriveMin || a.steps.length - b.steps.length)
  return found.slice(0, 6)
}

function materializeJourney(
  idx: GtfsIndex,
  j: RawJourney,
  midnightMs: number,
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  busTrafficFactor: number,
): TripCandidate | null {
  const legs: JourneyLeg[] = []
  const stops: TransitStopLeg[] = []
  const allPath: [number, number][] = [[from.lat, from.lon]]

  const departMs = midnightMs + j.departMin * MINUTE_MS
  const arriveMs = midnightMs + j.arriveMin * MINUTE_MS
  if (arriveMs <= departMs) return null

  const firstStop = idx.stops[j.originStop]
  const firstStopPt: [number, number] = [firstStop[1] / 1e5, firstStop[2] / 1e5]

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
  let totalTrafficDelayMin = 0
  let hasMixedRoadLeg = false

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
    if (MIXED_TRAFFIC_MODES.has(vKind)) hasMixedRoadLeg = true
    totalTrafficDelayMin += step.trafficDelayMin ?? 0

    const patStops = pat[2]
    const bPos = step.boardPos!
    const aPos = step.alightPos!
    const segPath: [number, number][] = []
    const stopsList: IntermediateStop[] = []
    for (let k = bPos; k <= aPos; k++) {
      const st = idx.stops[patStops[k]]
      const lat = st[1] / 1e5
      const lon = st[2] / 1e5
      segPath.push([lat, lon])
      allPath.push([lat, lon])
      stopsList.push({ name: st[0], lat, lon })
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
      stopsList,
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

  // Add subtle crowding dwell-time delay on heavily packed buses (>80 IBB rank)
  const demandRank = tripPeakDemand(stops)
  const dwellExtraMin = hasMixedRoadLeg && (demandRank ?? 0) >= 80 ? 2 : 0
  const finalArriveMs = arriveMs + dwellExtraMin * MINUTE_MS

  let activeMs = 0
  for (const l of legs) activeMs += l.duration * 1000
  const wait = Math.max(0, Math.round((finalArriveMs - departMs - activeMs) / MINUTE_MS))

  return {
    mode: 'transit',
    source: 'ibb-gtfs',
    estimated: false,
    realTime: false,
    depart: departMs,
    arrive: finalArriveMs,
    trafficFactor: hasMixedRoadLeg ? busTrafficFactor : 1.0,
    trafficDelayMin: totalTrafficDelayMin + dwellExtraMin,
    path: allPath,
    legs,
    stops,
    transfers: Math.max(0, stops.length - 1),
    walk: walkMinTotal,
    wait,
    detail: stops.map((s) => s.line).join(' → '),
    demandRank,
    routeTag: j.tag,
  }
}

export interface GtfsPlanOptions {
  vehicles?: number
  walk?: number
  transitModes?: TransitSubMode[]
  liveTrafficFactor?: number
}

export function planIstanbulGtfs(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  start: number,
  end: number,
  { vehicles = Infinity, walk = Infinity, transitModes, liveTrafficFactor }: GtfsPlanOptions = {},
): TripCandidate[] {
  const idx = loadGtfsIndex()
  if (!idx) return []
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return []
  if (haversineMeters(from, to) < 300) return []

  const allowedModes = new Set<TransitSubMode>(
    transitModes?.length ? transitModes : MODE_KINDS,
  )
  const hasRapidAllowed = [...allowedModes].some((m) => RAPID_TRANSIT_MODES.has(m))

  const maxWalkMin = Number.isFinite(walk) ? walk : 35
  const searchRadius = Math.min(1150, Math.max(700, maxWalkMin * 65))

  let originStops = nearbyStops(idx, from.lat, from.lon, searchRadius, 32)
  if (originStops.length < 4) {
    originStops = nearbyStops(idx, from.lat, from.lon, 1800, 22)
  }
  let destStops = nearbyStops(idx, to.lat, to.lon, searchRadius, 32)
  if (destStops.length < 4) {
    destStops = nearbyStops(idx, to.lat, to.lon, 1800, 22)
  }
  if (!originStops.length || !destStops.length) return []

  const destMap = new Map<number, { distM: number; walkMin: number }>()
  for (const d of destStops) destMap.set(d.stopIdx, { distM: d.distM, walkMin: d.walkMin })

  // Allow up to 3 vehicles by default so rich multimodal routes like M2 -> T5 -> 99A surface!
  const maxRounds = Number.isFinite(vehicles) ? Math.min(3, Math.max(1, vehicles)) : 3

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
  for (let si = 0; si < departSlots.length; si++) {
    const depMs = departSlots[si]
    const info = istanbulDayInfo(depMs)
    const tf = roadCongestionFactor(depMs, liveTrafficFactor)

    // Pass 1: Full multi-modal RAPTOR across all allowed modes (direct + 1-2 transfers)
    const rawPrimary = runRaptorAt(
      idx,
      originStops,
      destMap,
      info.minuteOfDay,
      info.dayType,
      maxRounds,
      maxWalkMin,
      allowedModes,
      tf,
      false,
    )

    // Pass 2 (first & middle slots): Rail-First Diversity Pass to surface M2 -> T5 -> 99A / M7 hybrid routes!
    const rawRail =
      hasRapidAllowed && maxRounds >= 2 && (si === 0 || si === Math.floor(departSlots.length / 2))
        ? runRaptorAt(
            idx,
            originStops,
            destMap,
            info.minuteOfDay,
            info.dayType,
            maxRounds,
            maxWalkMin,
            allowedModes,
            tf,
            true,
          )
        : []

    for (const rj of [...rawPrimary, ...rawRail]) {
      const trip = materializeJourney(idx, rj, info.midnightMs, from, to, tf)
      if (!trip) continue
      if (trip.depart < start || trip.depart > end) continue
      if ((trip.stops?.length ?? 0) > vehicles) continue
      if ((trip.walk ?? Infinity) > maxWalkMin) continue
      results.push(trip)
    }
  }

  return results
}
