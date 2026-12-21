import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { getHub, planBackbone, searchHubs } from '../src/lib/routing/backbone'
import { lineDemand, tripPeakDemand } from '../src/lib/routing/demand'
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

describe('Official built-in IBB GTFS RAPTOR router (917 lines, 14k+ stops)', () => {
  it('loads the compressed Istanbul GTFS index with 10,000+ real stops and 500+ routes', () => {
    const stats = getGtfsStats()
    assert.ok(stats, 'expected istanbul-gtfs.json.gz to load')
    assert.ok(stats.stops >= 10_000, `expected >= 10000 stops, got ${stats.stops}`)
    assert.ok(stats.routes >= 500, `expected >= 500 routes, got ${stats.routes}`)
    assert.ok(stats.patterns >= 1500, `expected >= 1500 patterns, got ${stats.patterns}`)
  })

  it('searches real Istanbul bus stops from IBB GTFS directly', () => {
    const gop = searchGtfsStops('Gaziosmanpaşa', 5)
    assert.ok(gop.length >= 1, 'expected Gaziosmanpaşa stops from IBB GTFS')
    const gumus = searchGtfsStops('Gümüşsuyu', 5)
    assert.ok(gumus.length >= 1, 'expected Gümüşsuyu stops from IBB GTFS')
  })

  it('plans Gaziosmanpaşa → Taksim / Gümüşsuyu with real IETT buses, stops & street paths', () => {
    const from = { lat: 41.0574, lon: 28.9154 } // Gaziosmanpaşa
    const to = { lat: 41.0355, lon: 28.9896 } // Gümüşsuyu / Taksim
    const start = Date.parse('2027-05-12T07:30:00+03:00')
    const end = Date.parse('2027-05-12T09:00:00+03:00')

    const t0 = Date.now()
    const trips = planIstanbulGtfs(from, to, start, end)
    const elapsed = Date.now() - t0

    assert.ok(trips.length >= 4, `expected >= 4 IBB GTFS trips, got ${trips.length}`)
    assert.ok(elapsed < 1500, `expected fast RAPTOR routing, took ${elapsed}ms`)

    const lines = new Set(trips.flatMap((t) => (t.stops ?? []).map((s) => s.line)))
    assert.ok(
      lines.has('55T') || lines.has('38T') || lines.has('36T'),
      `expected real Gaziosmanpaşa-Taksim IETT bus (55T/38T/36T), got ${[...lines].join(', ')}`,
    )
    const sample = trips.find((t) => t.detail.includes('55T')) ?? trips[0]
    assert.equal(sample.source, 'ibb-gtfs')
    assert.ok(sample.path.length >= 10, `expected detailed stop-by-stop path, got ${sample.path.length} points`)
    assert.ok((sample.stops?.[0].stopCount ?? 0) >= 5, 'expected real intermediate stop count')
  })

  it('plans Beylikdüzü → Mecidiyeköy and Kadıköy → Taksim via IBB GTFS', () => {
    const start = Date.parse('2027-05-12T08:00:00+03:00')
    const end = Date.parse('2027-05-12T09:00:00+03:00')

    const metrobus = planIstanbulGtfs(getHub('beylikduzu')!, getHub('mecidiyekoy')!, start, end)
    assert.ok(metrobus.length >= 2, 'expected Beylikdüzü → Mecidiyeköy GTFS trips')

    const cross = planIstanbulGtfs(getHub('kadikoy')!, getHub('taksim')!, start, end)
    assert.ok(cross.length >= 2, 'expected Kadıköy → Taksim GTFS trips')
  })
})

describe('Istanbul backbone fallback & hub search', () => {
  it('finds Gaziosmanpaşa and Taksim hubs with Turkish folding and builds fallback trips', () => {
    const gop = searchHubs('gaziosmanpasa')
    assert.ok(gop.length > 0)
    assert.match(gop[0].name, /Gaziosmanpaşa/)

    const trips = planBackbone(
      getHub('gaziosmanpasa')!,
      getHub('taksim')!,
      Date.parse('2027-05-12T07:30:00+03:00'),
      Date.parse('2027-05-12T09:00:00+03:00'),
    )
    assert.ok(trips.length >= 4)
  })
})

describe('IBB traffic history & line demand', () => {
  it('shows slower average weekday speed during rush hour than early morning', () => {
    const early = historicalSpeed(Date.parse('2027-05-12T04:30:00+03:00'))
    const rush = historicalSpeed(Date.parse('2027-05-12T18:00:00+03:00'))
    assert.ok(early.kmh > rush.kmh)
  })

  it('expands a base car trip across departure slots with traffic multipliers', () => {
    const start = Date.parse('2027-05-12T06:00:00+03:00')
    const end = Date.parse('2027-05-12T08:30:00+03:00')
    const base: TripCandidate = {
      mode: 'car',
      source: 'osrm',
      depart: start,
      arrive: start + 25 * MINUTE_MS,
      path: [
        [41.057, 28.915],
        [41.037, 28.985],
      ],
      detail: 'OSRM',
    }
    const expanded = expandRoadWindow(base, start, end, 30)
    assert.equal(expanded.length, 6)
    assert.ok(
      expanded.at(-1)!.arrive - expanded.at(-1)!.depart >
        expanded[0].arrive - expanded[0].depart,
    )
  })

  it('returns IBB weekday demand rank for 55T and null on weekends', () => {
    const weekdayRush = Date.parse('2027-05-12T08:15:00+03:00')
    const sunday = Date.parse('2027-05-16T08:15:00+03:00')
    const rank = lineDemand('55T', weekdayRush)
    assert.ok(typeof rank === 'number' && rank >= 80)
    assert.equal(lineDemand('55T', sunday), null)
    assert.equal(tripPeakDemand([{ line: '55T', time: weekdayRush }]), rank)
  })
})

describe('HERE v8 & Google Routes v2 parsers + quota circuit breakers', () => {
  it('decodes HERE flexible polylines and parses HERE Public Transit v8 responses', () => {
    // Official HERE flexible-polyline test vector (precision 5: [50.10228, 8.69821], ...)
    const pts = decodeHerePolyline('BFoz5xJ67i1B1B7PzIhaxL7Y')
    assert.ok(pts.length >= 2, `expected decoded HERE polyline points, got ${pts.length}`)
    assert.ok(Math.abs(pts[0][0] - 50.10228) < 0.001)
    assert.ok(Math.abs(pts[0][1] - 8.69821) < 0.001)

    const reqDep = Date.parse('2027-05-12T08:00:00+03:00')
    const trip = parseHereRoute(
      {
        sections: [
          {
            type: 'pedestrian',
            departure: { time: '2027-05-12T08:02:00+03:00', place: { name: 'Başlangıç' } },
            arrival: { time: '2027-05-12T08:05:00+03:00', place: { name: 'Gaziosmanpaşa Meydan' } },
            travelSummary: { duration: 180, length: 240 },
          },
          {
            type: 'transit',
            departure: { time: '2027-05-12T08:06:00+03:00', place: { name: 'Gaziosmanpaşa Meydan' } },
            arrival: { time: '2027-05-12T08:38:00+03:00', place: { name: 'Taksim Tünel' } },
            travelSummary: { duration: 1920, length: 9100 },
            intermediateStops: [{}, {}, {}, {}, {}],
            transport: {
              mode: 'bus',
              shortName: '55T',
              headsign: 'Taksim',
              color: '#eab308',
            },
          },
        ],
      },
      'transit',
      reqDep,
      { lat: 41.0574, lon: 28.9154 },
      { lat: 41.0369, lon: 28.9851 },
    )

    assert.ok(trip)
    assert.equal(trip.source, 'here')
    assert.equal(trip.detail, '55T')
    assert.equal(trip.stops?.[0].stopCount, 6)
    assert.equal(trip.stops?.[0].from, 'Gaziosmanpaşa Meydan')
    assert.equal(trip.stops?.[0].to, 'Taksim Tünel')
  })

  it('decodes Google Routes v2 polylines & TRANSIT responses', () => {
    assert.equal(parseGoogleSeconds('1845s'), 1845)
    const pts = decodeGooglePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')
    assert.equal(pts.length, 3)

    const trip = parseGoogleRoute(
      {
        duration: '2280s',
        distanceMeters: 9400,
        polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
        legs: [
          {
            steps: [
              { travelMode: 'WALK', staticDuration: '240s', distanceMeters: 280 },
              {
                travelMode: 'TRANSIT',
                staticDuration: '1860s',
                distanceMeters: 8900,
                transitDetails: {
                  headsign: 'Taksim Tünel',
                  stopCount: 14,
                  stopDetails: {
                    departureStop: { name: 'Gaziosmanpaşa Meydan' },
                    arrivalStop: { name: 'Taksim Tünel' },
                    departureTime: '2027-05-12T08:05:00+03:00',
                    arrivalTime: '2027-05-12T08:36:00+03:00',
                  },
                  transitLine: {
                    nameShort: '55T',
                    color: '#eab308',
                    textColor: '#18181b',
                    vehicle: { type: 'BUS' },
                  },
                },
              },
            ],
          },
        ],
      },
      'transit',
      Date.parse('2027-05-12T08:00:00+03:00'),
      { lat: 41.0574, lon: 28.9154 },
      { lat: 41.0369, lon: 28.9851 },
    )
    assert.ok(trip)
    assert.equal(trip.detail, '55T')
  })

  it('enforces independent daily circuit breakers for both Google and HERE', () => {
    const prevG = process.env.GOOGLE_MAPS_API_KEY
    const prevGLim = process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT
    const prevH = process.env.HERE_API_KEY
    const prevHLim = process.env.ROUTEMPO_DAILY_HERE_LIMIT
    try {
      process.env.GOOGLE_MAPS_API_KEY = 'test-fake-google-key-123456'
      process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT = '1'
      process.env.HERE_API_KEY = 'test-fake-here-key-12345678'
      process.env.ROUTEMPO_DAILY_HERE_LIMIT = '2'
      resetQuotaForTest()

      assert.equal(consumeGoogleBudget(1), true)
      assert.equal(consumeGoogleBudget(1), false)
      assert.equal(consumeHereBudget(1), true)
      assert.equal(consumeHereBudget(1), true)
      assert.equal(consumeHereBudget(1), false)

      const st = getProviderStatus()
      assert.equal(st.remaining, 0)
      assert.equal(st.hereRemaining, 0)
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
    assert.equal(getLineVisual('55T', 'BUS').bg, '#eab308')
  })
})

describe('Pareto optimization & trip filtering', () => {
  it('picks earliest, shortest, and balanced options cleanly', () => {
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
        arrive: start + 52 * MINUTE_MS,
        walk: 6,
        stops: [{ mode: 'BUS', line: '55T', from: 'A', to: 'B', time: start + 15 * MINUTE_MS, arrival: start + 49 * MINUTE_MS }],
        path: [[41, 28.9], [41.03, 28.98]],
        detail: '55T',
      },
      {
        mode: 'transit',
        source: 'ibb-gtfs',
        depart: start + 30 * MINUTE_MS,
        arrive: start + 62 * MINUTE_MS,
        walk: 5,
        stops: [{ mode: 'BUS', line: '38T', from: 'A', to: 'B', time: start + 30 * MINUTE_MS, arrival: start + 60 * MINUTE_MS }],
        path: [[41, 28.9], [41.03, 28.98]],
        detail: '38T',
      },
    ]

    const { matches } = filterTrips(rows, { start, end, vehicles: 2, walk: 10 })
    assert.equal(matches.length, 3)
    const opt = optimize(matches, start)
    assert.equal(opt.earliest?.depart, start)
    assert.equal(opt.shortest?.depart, start + 30 * MINUTE_MS)
    assert.ok(opt.balanced)
  })
})
