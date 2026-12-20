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
import { expandRoadWindow, historicalSpeed } from '../src/lib/routing/history'
import { getLineVisual } from '../src/lib/routing/line-colors'
import { consumeGoogleBudget, getProviderStatus, resetQuotaForTest } from '../src/lib/routing/quota'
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

describe('Istanbul backbone & IETT trunk corridors', () => {
  it('finds Gaziosmanpaşa and Taksim hubs with Turkish folding', () => {
    const gop = searchHubs('gaziosmanpasa')
    assert.ok(gop.length > 0)
    assert.match(gop[0].name, /Gaziosmanpaşa/)

    const taksim = searchHubs('taksim')
    assert.ok(taksim.length > 0)
  })

  it('plans Gaziosmanpaşa → Taksim with direct 55T/38T buses and exact stop names', () => {
    const from = getHub('gaziosmanpasa')!
    const to = getHub('taksim')!
    const start = Date.parse('2027-05-12T07:30:00+03:00')
    const end = Date.parse('2027-05-12T09:00:00+03:00')

    const trips = planBackbone(from, to, start, end)
    assert.ok(trips.length >= 4, `expected >= 4 trips, got ${trips.length}`)
    const lines = new Set(trips.flatMap((t) => (t.stops ?? []).map((s) => s.line)))
    assert.ok(lines.has('55T'), `expected 55T in ${[...lines].join(', ')}`)

    const first = trips[0]
    assert.ok(first.stops && first.stops.length >= 1)
    assert.ok(first.stops[0].from.length > 2)
    assert.ok(first.stops[0].to.length > 2)
    assert.ok(first.path.length >= 3)
  })

  it('plans Kadıköy → Taksim multimodal rail/ferry routes', () => {
    const from = getHub('kadikoy')!
    const to = getHub('taksim')!
    const start = Date.parse('2027-05-12T08:00:00+03:00')
    const end = Date.parse('2027-05-12T09:30:00+03:00')
    const trips = planBackbone(from, to, start, end)
    assert.ok(trips.length >= 3)
    assert.ok(trips.some((t) => t.detail.includes('Marmaray') || t.detail.includes('Vapur')))
  })
})

describe('IBB traffic history & line demand', () => {
  it('shows slower average weekday speed during rush hour than early morning', () => {
    const early = historicalSpeed(Date.parse('2027-05-12T04:30:00+03:00'))
    const rush = historicalSpeed(Date.parse('2027-05-12T18:00:00+03:00'))
    assert.ok(early.kmh > rush.kmh, `expected ${early.kmh} > ${rush.kmh}`)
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
    const rushDur = expanded.at(-1)!.arrive - expanded.at(-1)!.depart
    const earlyDur = expanded[0].arrive - expanded[0].depart
    assert.ok(rushDur > earlyDur, `expected rush ${rushDur} > early ${earlyDur}`)
  })

  it('returns IBB weekday demand rank for 55T and null on weekends', () => {
    const weekdayRush = Date.parse('2027-05-12T08:15:00+03:00')
    const sunday = Date.parse('2027-05-16T08:15:00+03:00')
    const rank = lineDemand('55T', weekdayRush)
    assert.ok(typeof rank === 'number' && rank >= 80, `expected high morning rank for 55T, got ${rank}`)
    assert.equal(lineDemand('55T', sunday), null)
    assert.equal(tripPeakDemand([{ line: '55T', time: weekdayRush }]), rank)
  })
})

describe('Google Routes API v2 parser & quota circuit breaker', () => {
  it('decodes Google precision-5 encoded polylines and duration strings', () => {
    assert.equal(parseGoogleSeconds('1845s'), 1845)
    assert.equal(parseGoogleSeconds('bad'), 0)
    const pts = decodeGooglePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')
    assert.equal(pts.length, 3)
    assert.ok(Math.abs(pts[0][0] - 38.5) < 0.01)
    assert.ok(Math.abs(pts[0][1] - -120.2) < 0.01)
  })

  it('parses a Google Routes v2 TRANSIT itinerary with exact IETT bus stops & colors', () => {
    const reqDep = Date.parse('2027-05-12T08:00:00+03:00')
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
                    name: 'Gaziosmanpaşa - Taksim',
                    color: '#eab308',
                    textColor: '#18181b',
                    vehicle: { type: 'BUS' },
                  },
                },
              },
              { travelMode: 'WALK', staticDuration: '180s', distanceMeters: 220 },
            ],
          },
        ],
      },
      'transit',
      reqDep,
      { lat: 41.0574, lon: 28.9154 },
      { lat: 41.0369, lon: 28.9851 },
    )

    assert.ok(trip)
    assert.equal(trip.source, 'google')
    assert.equal(trip.realTime, true)
    assert.equal(trip.detail, '55T')
    assert.equal(trip.walk, 7)
    assert.equal(trip.stops?.[0].from, 'Gaziosmanpaşa Meydan')
    assert.equal(trip.stops?.[0].to, 'Taksim Tünel')
    assert.equal(trip.stops?.[0].stopCount, 14)
    assert.equal(trip.stops?.[0].color, '#eab308')
  })

  it('enforces daily Google budget limit and maps official Istanbul line colors', () => {
    const prevKey = process.env.GOOGLE_MAPS_API_KEY
    const prevLimit = process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT
    try {
      process.env.GOOGLE_MAPS_API_KEY = 'test-fake-api-key-1234567890'
      process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT = '2'
      resetQuotaForTest()

      assert.equal(consumeGoogleBudget(1), true)
      assert.equal(consumeGoogleBudget(1), true)
      assert.equal(consumeGoogleBudget(1), false)
      assert.equal(getProviderStatus().remaining, 0)
    } finally {
      if (prevKey === undefined) delete process.env.GOOGLE_MAPS_API_KEY
      else process.env.GOOGLE_MAPS_API_KEY = prevKey
      if (prevLimit === undefined) delete process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT
      else process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT = prevLimit
      resetQuotaForTest()
    }

    assert.equal(getLineVisual('M2', 'SUBWAY').bg, '#009b4c')
    assert.equal(getLineVisual('Marmaray', 'RAIL').bg, '#0b4f8c')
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
        source: 'backbone',
        depart: start,
        arrive: start + 50 * MINUTE_MS,
        walk: 8,
        stops: [{ mode: 'BUS', line: '55T', from: 'A', to: 'B', time: start, arrival: start + 45 * MINUTE_MS }],
        path: [[41, 28.9], [41.03, 28.98]],
        detail: '55T',
      },
      {
        mode: 'transit',
        source: 'backbone',
        depart: start + 15 * MINUTE_MS,
        arrive: start + 52 * MINUTE_MS,
        walk: 6,
        stops: [{ mode: 'BUS', line: '55T', from: 'A', to: 'B', time: start + 15 * MINUTE_MS, arrival: start + 49 * MINUTE_MS }],
        path: [[41, 28.9], [41.03, 28.98]],
        detail: '55T',
      },
      {
        mode: 'transit',
        source: 'backbone',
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
