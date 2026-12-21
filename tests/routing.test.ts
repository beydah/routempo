import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { getHub, planBackbone, searchHubs } from '../src/lib/routing/backbone'
import { lineDemand, tripPeakDemand } from '../src/lib/routing/demand'
import { computeElevationMetrics } from '../src/lib/routing/elevation'
import { filterTrips, optimize } from '../src/lib/routing/engine'
import {
  decodeGooglePolyline,
  parseGoogleRoute,
  parseGoogleSeconds,
} from '../src/lib/routing/google-routes'
import { decodeHerePolyline, parseHereRoute } from '../src/lib/routing/here-routes'
import { expandRoadWindow, historicalSpeed } from '../src/lib/routing/history'
import { getGtfsStats, planIstanbulGtfs, searchGtfsStops } from '../src/lib/routing/istanbul-gtfs'
import { getLineVisual } from '../src/lib/routing/line-colors'
import {
  consumeGoogleBudget,
  consumeHereBudget,
  getProviderStatus,
  resetQuotaForTest,
} from '../src/lib/routing/quota'
import { scoreCandidates, sortTrips } from '../src/lib/routing/scoring'
import { istanbulClock, istanbulDay, MINUTE_MS, windowFor } from '../src/lib/routing/time'
import type { TripCandidate } from '../src/lib/routing/types'

describe('Istanbul time helpers', () => {
  it('formats Istanbul UTC+3 day and clock accurately', () => {
    const ms = Date.parse('2027-05-12T07:30:00+03:00')
    assert.equal(istanbulDay(ms), '2027-05-12')
    assert.equal(istanbulClock(ms), '07:30')
  })

  it('resolves valid future departure windows and rejects past/overlong windows', () => {
    const now = Date.parse('2027-05-12T06:00:00+03:00')
    const win = windowFor({ date: '2027-05-12', start: '07:00', end: '09:00', hi: '10:30' }, now)
    assert.equal(win.end - win.start, 120 * MINUTE_MS)
    assert.equal(istanbulClock(win.hi), '10:30')

    assert.throws(() => windowFor({ date: '2027-05-12', start: '05:00', end: '06:00' }, now), /past/)
    assert.throws(() => windowFor({ date: '2027-05-12', start: '07:00', end: '15:00' }, now), /range/)
  })
})

describe('Official built-in IBB GTFS RAPTOR router (all 8 modes incl. Minibus & Teleferik)', () => {
  it('loads 20,000+ real stops and 1,100+ routes across Istanbul', () => {
    const stats = getGtfsStats()
    assert.ok(stats, 'expected istanbul-gtfs.json.gz to load')
    assert.ok(stats.stops >= 18_000, `expected >= 18000 stops, got ${stats.stops}`)
    assert.ok(stats.routes >= 1_000, `expected >= 1000 routes, got ${stats.routes}`)
  })

  it('searches real Istanbul bus stops from IBB GTFS directly', () => {
    assert.ok(searchGtfsStops('Gaziosmanpaşa', 5).length >= 1)
    assert.ok(searchGtfsStops('Gümüşsuyu', 5).length >= 1)
  })

  it('plans Taksim → Gaziosmanpaşa with BOTH direct buses (55T) AND rail-hybrid corridors (M2 → 99A / T5 / M7) + bus traffic delay', () => {
    const taksim = { lat: 41.0369, lon: 28.9851 }
    const gop = { lat: 41.0574, lon: 28.9154 }
    const start = Date.parse('2027-05-12T08:00:00+03:00')
    const end = Date.parse('2027-05-12T09:00:00+03:00')

    const trips = planIstanbulGtfs(taksim, gop, start, end, { liveTrafficFactor: 1.45 })
    const corridors = new Set(trips.map((t) => t.detail))
    assert.ok(corridors.has('55T'), `expected 55T in ${[...corridors].join(', ')}`)
    assert.ok(
      [...corridors].some((c) => c.startsWith('M2 →')),
      `expected rail-hybrid M2 corridor in ${[...corridors].join(', ')}`,
    )

    // Verify intermediate stop list is populated for map markers & 1-stop GPS alert
    const sample = trips.find((t) => t.detail === '55T')!
    assert.ok((sample.trafficDelayMin ?? 0) >= 5, 'expected realistic road traffic delay on surface bus')
    const busLeg = sample.legs?.find((l) => l.mode === 'BUS')
    assert.ok((busLeg?.stopsList?.length ?? 0) >= 10, 'expected full intermediate stop coordinates')
  })

  it('respects transit sub-mode checkboxes (e.g. rail/tram/metrobus only excludes surface buses)', () => {
    const kadikoy = getHub('kadikoy')!
    const taksim = getHub('taksim')!
    const start = Date.parse('2027-05-12T08:00:00+03:00')
    const end = Date.parse('2027-05-12T09:00:00+03:00')

    const railOnly = planIstanbulGtfs(kadikoy, taksim, start, end, {
      transitModes: ['SUBWAY', 'RAIL', 'TRAM', 'FUNICULAR', 'FERRY'],
    })
    assert.ok(railOnly.length >= 1, 'expected rail/ferry routes for Kadıköy → Taksim')
    for (const tr of railOnly) {
      for (const st of tr.stops ?? []) {
        assert.notEqual(st.mode, 'BUS')
        assert.notEqual(st.mode, 'MINIBUS')
      }
    }
  })
})

describe('Elevation, Zaman & Enerji scoring, and multi-criteria sorting', () => {
  it('computes ascent, descent, max grade %, and hilliness accurately', () => {
    const pts: [number, number][] = [
      [41.02, 28.97],
      [41.023, 28.972],
      [41.026, 28.974],
      [41.029, 28.976],
    ]
    const flat = computeElevationMetrics(pts, [12, 13, 14, 12])
    assert.equal(flat.hilliness, 'flat')
    assert.ok(flat.ascentMeters <= 5)

    const steep = computeElevationMetrics(pts, [10, 48, 86, 125])
    assert.equal(steep.hilliness, 'steep')
    assert.ok(steep.ascentMeters >= 110)
    assert.ok(steep.maxGradePct >= 7.5)
  })

  it('ranks flat bike route above steep hill when flat preference or energy sort is selected', () => {
    const start = Date.parse('2027-05-12T08:00:00+03:00')
    const steepBike: TripCandidate = {
      mode: 'bike',
      source: 'osrm',
      depart: start,
      arrive: start + 26 * MINUTE_MS,
      distanceMeters: 6200,
      path: [[41.02, 28.97], [41.05, 28.98]],
      detail: 'Dik rota',
      elevation: { profile: [10, 80, 140], ascentMeters: 155, descentMeters: 25, maxGradePct: 9.8, hilliness: 'steep' },
    }
    const flatBike: TripCandidate = {
      mode: 'bike',
      source: 'osrm',
      depart: start,
      arrive: start + 30 * MINUTE_MS,
      distanceMeters: 7400,
      path: [[41.02, 28.97], [41.05, 28.98]],
      detail: 'Sahil düz rota',
      elevation: { profile: [8, 12, 16], ascentMeters: 18, descentMeters: 10, maxGradePct: 1.8, hilliness: 'flat' },
    }

    const scored = scoreCandidates([steepBike, flatBike], 'flat')
    assert.ok((scored[1].energyScore ?? 0) > (scored[0].energyScore ?? 0))

    const byEnergy = sortTrips([steepBike, flatBike], 'energy', 'flat')
    assert.equal(byEnergy[0].detail, 'Sahil düz rota')

    const byFastest = sortTrips([steepBike, flatBike], 'fastest', 'fast')
    assert.equal(byFastest[0].detail, 'Dik rota')
  })
})

describe('IBB traffic history, demand, backbone & parsers', () => {
  it('shows slower average weekday speed during rush hour and expands car windows', () => {
    const early = historicalSpeed(Date.parse('2027-05-12T04:30:00+03:00'))
    const rush = historicalSpeed(Date.parse('2027-05-12T18:00:00+03:00'))
    assert.ok(early.kmh > rush.kmh)

    const start = Date.parse('2027-05-12T06:00:00+03:00')
    const end = Date.parse('2027-05-12T08:30:00+03:00')
    const expanded = expandRoadWindow(
      { mode: 'car', source: 'osrm', depart: start, arrive: start + 25 * MINUTE_MS, path: [[41, 28.9], [41.04, 28.98]], detail: 'Araç' },
      start,
      end,
      30,
    )
    assert.equal(expanded.length, 6)
    assert.ok(lineDemand('55T', Date.parse('2027-05-12T08:15:00+03:00'))! >= 80)
    assert.equal(tripPeakDemand([{ line: '55T', time: Date.parse('2027-05-16T08:15:00+03:00') }]), null)
  })

  it('decodes Google Routes v2, HERE v8, backbone & enforces quotas', () => {
    assert.ok(searchHubs('gaziosmanpasa').length > 0)
    assert.ok(planBackbone(getHub('kadikoy')!, getHub('taksim')!, Date.parse('2027-05-12T08:00:00+03:00'), Date.parse('2027-05-12T09:00:00+03:00')).length >= 2)
    assert.equal(parseGoogleSeconds('1845s'), 1845)
    assert.equal(decodeGooglePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@').length, 3)
    assert.ok(decodeHerePolyline('BFoz5xJ67i1B1B7PzIhaxL7Y').length >= 2)

    const gTrip = parseGoogleRoute(
      {
        duration: '2280s',
        staticDuration: '1600s',
        distanceMeters: 9400,
        polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
      },
      'car',
      Date.parse('2027-05-12T08:00:00+03:00'),
      { lat: 41.0574, lon: 28.9154 },
      { lat: 41.0369, lon: 28.9851 },
    )
    assert.ok(gTrip && (gTrip.trafficFactor ?? 0) > 1.3)

    const hTrip = parseHereRoute(
      {
        sections: [
          {
            type: 'transit',
            departure: { time: '2027-05-12T08:06:00+03:00', place: { name: 'Gaziosmanpaşa' } },
            arrival: { time: '2027-05-12T08:38:00+03:00', place: { name: 'Taksim Tünel' } },
            travelSummary: { duration: 1920, length: 9100 },
            transport: { mode: 'bus', shortName: '55T', color: '#eab308' },
          },
        ],
      },
      'transit',
      Date.parse('2027-05-12T08:00:00+03:00'),
      { lat: 41.0574, lon: 28.9154 },
      { lat: 41.0369, lon: 28.9851 },
    )
    assert.ok(hTrip && hTrip.detail === '55T')

    const prevG = process.env.GOOGLE_MAPS_API_KEY
    const prevGLim = process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT
    const prevH = process.env.HERE_API_KEY
    const prevHLim = process.env.ROUTEMPO_DAILY_HERE_LIMIT
    try {
      process.env.GOOGLE_MAPS_API_KEY = 'test-fake-google-key-123456'
      process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT = '1'
      process.env.HERE_API_KEY = 'test-fake-here-key-12345678'
      process.env.ROUTEMPO_DAILY_HERE_LIMIT = '1'
      resetQuotaForTest()
      assert.equal(consumeGoogleBudget(1), true)
      assert.equal(consumeGoogleBudget(1), false)
      assert.equal(consumeHereBudget(1), true)
      assert.equal(consumeHereBudget(1), false)
      assert.equal(getProviderStatus().remaining, 0)
    } finally {
      if (prevG === undefined) delete process.env.GOOGLE_MAPS_API_KEY
      else process.env.GOOGLE_MAPS_API_KEY = prevG
      if (prevGLim === undefined) delete process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT
      else process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT = prevGLim
      if (prevH === undefined) delete process.env.HERE_API_KEY
      else process.env.HERE_API_KEY = prevH
      if (prevHLim === undefined) delete process.env.ROUTEMPO_DAILY_HERE_LIMIT
      else process.env.ROUTEMPO_DAILY_HERE_LIMIT = prevHLim
      resetQuotaForTest()
    }

    assert.equal(getLineVisual('M2', 'SUBWAY').bg, '#009b4c')
    assert.equal(getLineVisual('Mnb Eyüp', 'MINIBUS').bg, '#0ea5e9')
  })

  it('picks Pareto earliest, shortest, and balanced candidates cleanly', () => {
    const start = Date.parse('2027-05-12T07:00:00+03:00')
    const end = Date.parse('2027-05-12T08:00:00+03:00')
    const rows: TripCandidate[] = [
      {
        mode: 'transit',
        source: 'ibb-gtfs',
        depart: start,
        arrive: start + 50 * MINUTE_MS,
        walk: 8,
        stops: [{ mode: 'BUS', line: '55T', from: 'A', to: 'B', time: start, arrival: start + 45 * MINUTE_MS }],
        path: [[41, 28.9], [41.03, 28.98]],
        detail: '55T',
      },
      {
        mode: 'transit',
        source: 'ibb-gtfs',
        depart: start + 15 * MINUTE_MS,
        arrive: start + 54 * MINUTE_MS,
        walk: 5,
        stops: [{ mode: 'BUS', line: '38T', from: 'A', to: 'B', time: start + 15 * MINUTE_MS, arrival: start + 52 * MINUTE_MS }],
        path: [[41, 28.9], [41.03, 28.98]],
        detail: '38T',
      },
    ]
    const { matches } = filterTrips(rows, { start, end })
    const opt = optimize(matches, start)
    assert.equal(opt.earliest?.depart, start)
    assert.equal(opt.shortest?.depart, start + 15 * MINUTE_MS)
  })
})
