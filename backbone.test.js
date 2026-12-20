import test from 'node:test'
import assert from 'node:assert/strict'
import {getHub, planBackbone, PRESETS, searchHubs} from './backbone.js'

test('Turkish-aware instant hub search matches diacritics and partial names', () => {
  const kad = searchHubs('kadikoy')
  assert.ok(kad.length >= 1 && kad[0].name.includes('Kadıköy'))
  const sisli = searchHubs('mecid')
  assert.ok(sisli.some(h => h.name.includes('Mecidiyeköy')))
  assert.deepEqual(searchHubs('a'), [])
})

test('All iconic Istanbul presets produce realistic multimodal backbone trips', () => {
  const start = Date.parse('2026-12-21T07:00:00+03:00')
  const end = Date.parse('2026-12-21T09:00:00+03:00')
  for (const preset of PRESETS) {
    const from = getHub(preset.from)
    const to = getHub(preset.to)
    const trips = planBackbone(from, to, start, end)
    assert.ok(trips.length >= 3, `${preset.label} returned too few trips: ${trips.length}`)
    for (const r of trips) {
      assert.equal(r.mode, 'transit')
      assert.equal(r.estimated, true)
      assert.ok(r.depart >= start && r.depart <= end)
      assert.ok(r.arrive > r.depart && (r.arrive - r.depart) < 120 * 60_000, `${preset.label} duration unrealistic`)
      assert.ok(r.path.length >= 2 && r.stops.length >= 1)
    }
  }
})

test('Mecidiyeköy to Bakırköy uses Metrobüs directly in under 55 min', () => {
  const start = Date.parse('2026-12-21T08:00:00+03:00')
  const trips = planBackbone(getHub('mecidiyekoy'), getHub('bakirkoy'), start, start + 60 * 60_000)
  assert.ok(trips.some(r => r.detail.includes('Metrobüs') && (r.arrive - r.depart) <= 55 * 60_000))
})

test('Night service keeps 24/7 Metrobüs available while pausing daytime-only ferries', () => {
  const night = Date.parse('2026-12-21T02:30:00+03:00')
  const trips = planBackbone(getHub('mecidiyekoy'), getHub('sogutlucesme'), night, night + 30 * 60_000)
  assert.ok(trips.length >= 1)
  assert.ok(trips.every(r => r.detail.includes('Metrobüs')))
})
