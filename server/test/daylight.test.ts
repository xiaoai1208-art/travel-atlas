import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daylightOrder, needsDaylight, ruleEngine, scheduleDay, sunFor } from '../src/planner/ruleEngine.ts'
import { classify } from '../src/planner/categories.ts'
import { localSun } from '../src/planner/sun.ts'
import type { Candidate, PlanInput, Transfer, VisitItem, Weather } from '../src/planner/types.ts'

const reykjavik: [number, number] = [64.146, -21.94]

function place(id: string, latlng: [number, number], typeIds: string[], visitMin?: number): Candidate {
  const cls = classify(typeIds)
  return {
    id,
    name: { zh: id, en: id },
    description: { zh: null, en: null },
    latlng,
    categories: cls.categories,
    typeIds,
    indoor: cls.indoor,
    mealOnly: cls.mealOnly,
    sitelinks: 10,
    whs: false,
    website: null,
    address: null,
    wikipedia: { zh: null, en: null },
    sourceUrl: `https://www.wikidata.org/wiki/${id}`,
    image: null,
    visitMin: visitMin ?? cls.visitMin,
    distanceFromCentreKm: 1,
  }
}
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
test('churches and museums do not need daylight; parks and mountains do', () => {
  assert.equal(needsDaylight(place('C', reykjavik, ['Q16970'])), false)
  assert.equal(needsDaylight(museum), false)
  assert.equal(needsDaylight(place('P', reykjavik, ['Q22698'])), true)
  assert.equal(needsDaylight(place('Mt', reykjavik, ['Q8502'])), true)
})

const visitsOf = (items: Array<{ kind: string }>) => items.filter((i): i is VisitItem => i.kind === 'visit')

test('sunrise and sunset come from the solar equations (Reykjavík in December and June)', () => {
  const dec = localSun('2026-12-15', reykjavik, 0)
  assert.ok(dec && typeof dec === 'object')
  assert.ok(Math.abs(dec.rise - (11 * 60 + 18)) <= 10, `rise ${dec.rise}`)
  assert.ok(Math.abs(dec.set - (15 * 60 + 30)) <= 10, `set ${dec.set}`)
  assert.equal(localSun('2026-12-15', [69.65, 18.96], 3600), 'polar_night')
  assert.equal(localSun('2026-12-15', reykjavik, null), null, 'no time zone → no guess')
  assert.deepEqual(sunFor('2026-12-15', reykjavik, { byDate: {}, forecastUntil: null, utcOffsetSec: 0 }), { rise: '11:15', set: '15:30' })
})

const museum = place('M', reykjavik, ['Q33506'], 120)
const gallery = place('G', reykjavik, ['Q33506'], 90)
const hike = place('H', [64.15, -21.9], ['Q8502'], 180)
const sun = { rise: '11:15', set: '15:30' }

test('an automatic plan keeps outdoor places in daylight: outdoors first, or left for another day', () => {
  const r = scheduleDay([museum, gallery, hike], 'moderate', [], new Set(), true, '2026-12-15', undefined, { sun })
  for (const v of visitsOf(r.items)) {
    const c = [museum, gallery, hike].find((x) => x.id === v.candidateId)!
    if (!c.indoor) assert.ok(toMin(v.end) <= toMin(sun.set) + 20, `${c.id} ends ${v.end} after sunset`)
  }
  // The hike fits in the daylight, or (with the trip there after lunch counted) waits for another day.
  const hikeVisit = visitsOf(r.items).find((v) => v.candidateId === 'H')
  if (hikeVisit) assert.ok(toMin(hikeVisit.start) >= toMin(sun.rise) - 20, `hike starts ${hikeVisit.start}, before sunrise`)
  else assert.ok(r.trimmed.some((c) => c.id === 'H'), 'a hike that no longer fits is left for another day')
  assert.equal(visitsOf(r.items)[0]!.candidateId, 'M', 'a museum fills the dark morning')
  assert.deepEqual(daylightOrder([museum, hike], 9 * 60, 15, { rise: '06:00', set: '20:00' }), [museum, hike], 'long days keep the order')
})

test("a user's own order is kept, with an after-dark warning", () => {
  const r = scheduleDay([museum, gallery, hike], 'moderate', [], new Set(), false, '2026-12-15', undefined, { sun })
  assert.deepEqual(visitsOf(r.items).map((v) => v.candidateId), ['M', 'G', 'H'])
  assert.ok(r.warnings.includes('after_dark'))
})

test('a transfer from the previous city opens the day; sights start after it and lunch is on the way', () => {
  const transfer: Transfer = { fromName: 'Reykjavík', toName: 'Höfn', minutes: 360, km: 458, mode: 'drive', source: 'routed' }
  // A church, not a museum: a museum reached at 15:30 would be cut (museums usually close by 17:00).
  const church = place('Ch', reykjavik, ['Q16970'], 60)
  const r = scheduleDay([church], 'moderate', [], new Set(), true, '2026-12-19', undefined, { transfer })
  const first = r.items[0]!
  assert.equal(first.kind, 'transfer')
  assert.equal((first as { end: string }).end, '15:00')
  const v = visitsOf(r.items)[0]!
  assert.ok(toMin(v.start) >= 15 * 60, `visit starts ${v.start}`)
  assert.ok(!r.items.some((i) => i.kind === 'meal' && (i as { meal: string }).meal === 'lunch'), 'no separate lunch')
  assert.ok(r.items.some((i) => i.kind === 'meal' && (i as { meal: string }).meal === 'dinner'))
})

test('a whole plan in Reykjavík in December puts no outdoor visit after dark', () => {
  const input: PlanInput = {
    destination: { name: 'Reykjavík', displayName: 'Reykjavík', countryCode: 'IS', latlng: reykjavik, radiusKm: 8, osmUrl: null, wikidataId: null },
    startDate: '2026-12-15',
    endDate: '2026-12-16',
    travellers: 2,
    budget: null,
    currency: 'ISK',
    preferences: [],
    keywords: [],
    pace: 'moderate',
    edgeDays: 'full',
  }
  const outdoor = [0, 1, 2, 3, 4].map((i) => place(`P${i}`, [64.14 + i * 0.003, -21.93], ['Q22698'], 90))
  const indoor = [0, 1, 2, 3].map((i) => place(`I${i}`, [64.145 + i * 0.002, -21.94], ['Q33506'], 90))
  const weather: Weather = { byDate: {}, forecastUntil: null, utcOffsetSec: 0 }
  const plan = ruleEngine.plan(input, [...outdoor, ...indoor], weather)
  const all = [...outdoor, ...indoor]
  for (const d of plan.days) {
    assert.ok(d.sun && typeof d.sun === 'object')
    const set = toMin((d.sun as { set: string }).set)
    const rise = toMin((d.sun as { rise: string }).rise)
    for (const v of visitsOf(d.items)) {
      const c = all.find((x) => x.id === v.candidateId)!
      if (!c.indoor) {
        assert.ok(toMin(v.end) <= set + 20, `${c.id} on ${d.date} ends ${v.end}, sunset ${set}`)
        assert.ok(toMin(v.start) >= rise - 20, `${c.id} on ${d.date} starts ${v.start}, sunrise ${rise}`)
      }
    }
  }
})
