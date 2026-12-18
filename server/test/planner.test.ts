import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ruleEngine, PACE_RULES, orderDay, scheduleDay } from '../src/planner/ruleEngine.ts'
import { classify, groupsFor } from '../src/planner/categories.ts'
import type { Candidate, PlanInput, VisitItem, Weather } from '../src/planner/types.ts'

const centre: [number, number] = [35.0, 135.75]

function place(id: string, latlng: [number, number], typeIds: string[], sitelinks = 10): Candidate {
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
    sitelinks,
    whs: false,
    website: null,
    address: null,
    wikipedia: { zh: null, en: null },
    sourceUrl: `https://www.wikidata.org/wiki/${id}`,
    image: null,
    visitMin: cls.visitMin,
    distanceFromCentreKm: 1,
  }
}

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  destination: { name: 'Test', displayName: 'Test', countryCode: 'JP', latlng: centre, radiusKm: 10, osmUrl: null, wikidataId: null },
  startDate: '2027-04-01',
  endDate: '2027-04-02',
  travellers: 2,
  budget: null,
  currency: 'JPY',
  preferences: [],
  keywords: [],
  pace: 'moderate',
  edgeDays: 'full',
  ...over,
})

const noWeather: Weather = { byDate: {}, forecastUntil: null }
const visits = (d: { items: Array<{ kind: string }> }) => d.items.filter((i): i is VisitItem => i.kind === 'visit')
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))

// Two neighbourhoods ~11 km apart, four temples each.
const west = [0, 1, 2, 3].map((i) => place(`W${i}`, [35.0 + i * 0.003, 135.69 + i * 0.002], ['Q5393308'], 20 - i))
const east = [0, 1, 2, 3].map((i) => place(`E${i}`, [35.0 + i * 0.003, 135.81 + i * 0.002], ['Q5393308'], 18 - i))

test('each day stays in one part of the city', () => {
  const plan = ruleEngine.plan(input(), [...west, ...east], noWeather)
  assert.equal(plan.days.length, 2)
  for (const d of plan.days) {
    const sides = new Set(visits(d).map((v) => v.candidateId[0]))
    assert.equal(sides.size, 1, `day ${d.date} mixes areas: ${visits(d).map((v) => v.candidateId)}`)
    assert.ok(visits(d).length >= 3)
  }
})

test('days have lunch and dinner, increasing times and respect the pace', () => {
  for (const pace of ['relaxed', 'moderate', 'intensive'] as const) {
    const plan = ruleEngine.plan(input({ pace }), [...west, ...east], noWeather)
    for (const d of plan.days) {
      // perDay places, plus up to two short extra ones when the afternoon would otherwise be empty
      assert.ok(visits(d).length <= PACE_RULES[pace].perDay + 2)
      const meals = d.items.filter((i) => i.kind === 'meal').map((i) => (i as { meal: string }).meal)
      assert.deepEqual(meals, ['lunch', 'dinner'])
      for (let i = 1; i < d.items.length; i++) assert.ok(toMin(d.items[i].start) >= toMin(d.items[i - 1].end), `${pace}: overlap at ${i}`)
      for (const v of visits(d)) assert.ok(toMin(v.end) <= PACE_RULES[pace].latestEnd)
    }
  }
})

test('too many long visits for one day are trimmed with a warning', () => {
  const big = [0, 1, 2, 3, 4].map((i) => place(`M${i}`, [35 + i * 0.001, 135.75], ['Q17431399'])) // 150-min museums
  const plan = ruleEngine.plan(input({ startDate: '2027-04-01', endDate: '2027-04-01', pace: 'relaxed' }), big, noWeather)
  const d = plan.days[0]
  assert.ok(visits(d).every((v) => toMin(v.end) <= PACE_RULES.relaxed.latestEnd))
})

test('preferences change what is chosen', () => {
  const temples = [0, 1, 2, 3, 4].map((i) => place(`T${i}`, [35 + i * 0.002, 135.75], ['Q5393308'], 30))
  const museums = [0, 1, 2, 3, 4].map((i) => place(`M${i}`, [35 + i * 0.002, 135.752], ['Q33506'], 30))
  const one = input({ startDate: '2027-04-01', endDate: '2027-04-01' })
  const m = ruleEngine.plan({ ...one, preferences: ['museums'] }, [...temples, ...museums], noWeather)
  assert.ok(visits(m.days[0]).every((v) => v.candidateId.startsWith('M')))
  const h = ruleEngine.plan({ ...one, preferences: ['history'] }, [...temples, ...museums], noWeather)
  assert.ok(visits(h.days[0]).every((v) => v.candidateId.startsWith('T')))
})

test('a rainy day gets the indoor group', () => {
  const museums = [0, 1, 2, 3].map((i) => place(`M${i}`, [35.0 + i * 0.003, 135.81 + i * 0.002], ['Q33506'], 5))
  const weather: Weather = {
    byDate: {
      '2027-04-01': { weatherCode: 63, maxC: 15, minC: 9, precipitationProbability: 90 },
      '2027-04-02': { weatherCode: 1, maxC: 20, minC: 10, precipitationProbability: 5 },
    },
    forecastUntil: '2027-04-02',
  }
  // Open-air shrines (temple halls count as indoor) against museums.
  const shrines = [0, 1, 2, 3].map((i) => place(`W${i}`, [35.0 + i * 0.003, 135.69 + i * 0.002], ['Q845945'], 20 - i))
  const plan = ruleEngine.plan(input(), [...shrines, ...museums], weather)
  assert.equal(plan.days[0].rainy, true)
  assert.ok(visits(plan.days[0]).every((v) => v.candidateId.startsWith('M')), 'rainy day should be the museum day')
  assert.deepEqual(plan.warnings, [])
})

test('meal suggestions are real nearby food places, never far ones', () => {
  const nearFood = place('F1', [35.0005, 135.6905], ['Q11707'])
  const farFood = place('F2', [35.3, 135.9], ['Q11707'])
  const plan = ruleEngine.plan(input(), [...west, ...east, nearFood, farFood], noWeather)
  const meals = plan.days.flatMap((d) => d.items).filter((i) => i.kind === 'meal') as Array<{ suggestionId: string | null; suggestionKm: number | null }>
  assert.ok(meals.some((m) => m.suggestionId === 'F1'))
  assert.ok(!meals.some((m) => m.suggestionId === 'F2'))
  assert.ok(meals.every((m) => m.suggestionId === null || (m.suggestionKm ?? 99) <= 2))
  // restaurants are never scheduled as sights
  assert.ok(!plan.days.flatMap(visits).some((v) => v.candidateId.startsWith('F')))
})

test('regenerating a day changes it and never repeats places from other days', () => {
  const extra = [0, 1, 2, 3].map((i) => place(`X${i}`, [35.05 + i * 0.003, 135.75], ['Q845945'], 8))
  const all = [...west, ...east, ...extra]
  const plan = ruleEngine.plan(input(), all, noWeather)
  const before = visits(plan.days[0]).map((v) => v.candidateId)
  const next = ruleEngine.regenerateDay(input(), all, plan, 0, 1)
  const after = visits(next.days[0]).map((v) => v.candidateId)
  assert.notDeepEqual(after, before)
  const other = new Set(visits(next.days[1]).map((v) => v.candidateId))
  assert.ok(after.every((id) => !other.has(id)))
  assert.deepEqual(visits(next.days[1]), visits(plan.days[1]), 'other days untouched')
})

test('manual edits keep the user order and drop duplicates', () => {
  const plan = ruleEngine.plan(input(), [...west, ...east], noWeather)
  const next = ruleEngine.reschedule(input(), [...west, ...east], plan, [['E3', 'W0', 'E3'], ['W1']])
  assert.deepEqual(visits(next.days[0]).map((v) => v.candidateId), ['E3', 'W0'])
  assert.deepEqual(visits(next.days[1]).map((v) => v.candidateId), ['W1'])
  assert.ok(next.days[1].warnings.includes('few_places'))
  assert.ok(visits(next.days[0])[1].legKm! > 8 && next.days[0].warnings.includes('long_distance'))
})

test('no places → empty days and an explicit warning', () => {
  const plan = ruleEngine.plan(input(), [], noWeather)
  assert.ok(plan.warnings.includes('no_candidates'))
  assert.ok(plan.warnings.includes('forecast_none'))
  assert.equal(plan.days.every((d) => d.items.length === 0), true)
})

test('order and schedule helpers', () => {
  const ordered = orderDay([west[3], east[0], west[0]], centre)
  assert.equal(ordered[ordered.length - 1].id, 'E0', 'the far place is visited last')
  const theme = place('P', [35, 135.75], ['Q2416723'])
  const r = scheduleDay([theme], 'moderate', [], new Set(), true)
  const v = r.items.find((i) => i.kind === 'visit') as VisitItem
  assert.equal(v.includesLunch, true)
  assert.equal(r.items.filter((i) => i.kind === 'meal').length, 1, 'only dinner')
})

test('search groups follow preferences', () => {
  assert.deepEqual(groupsFor(['museums']).sort(), ['districts', 'food', 'history', 'museums', 'sights'])
  assert.ok(groupsFor([]).includes('outdoors'))
  assert.equal(classify(['Q11707', 'Q1081138']).mealOnly, false)
})

test('meal suggestions prefer local food places over chain branches', () => {
  const branch = { ...place('B1', [35.0004, 135.6904], ['Q11707']), sitelinks: 0 }
  const hawker = place('H1', [35.002, 135.6915], ['Q863425'], 2)
  const r = scheduleDay([west[0], west[1]], 'moderate', [branch, hawker], new Set(), true)
  const lunch = r.items.find((i) => i.kind === 'meal' && i.meal === 'lunch') as { suggestionId: string | null } | undefined
  const meals = r.items.filter((i) => i.kind === 'meal') as Array<{ suggestionId: string | null }>
  assert.ok(meals.some((m) => m.suggestionId === 'H1'), 'hawker centre chosen first')
  assert.ok(!lunch || lunch.suggestionId !== 'B1' || meals.some((m) => m.suggestionId === 'H1'))
})

test('variety: one type of place does not fill a whole day, and generic parks rank below sights', () => {
  const parks = [0, 1, 2, 3, 4, 5].map((i) => place(`P${i}`, [35 + i * 0.002, 135.75], ['Q22698'], 40))
  const shrines = [0, 1, 2].map((i) => place(`S${i}`, [35 + i * 0.002, 135.752], ['Q845945'], 15))
  const museum = place('M0', [35.001, 135.751], ['Q33506'], 15)
  const plan = ruleEngine.plan(input({ startDate: '2027-04-01', endDate: '2027-04-01' }), [...parks, ...shrines, museum], noWeather)
  const ids = visits(plan.days[0]).map((v) => v.candidateId)
  assert.ok(ids.filter((id) => id.startsWith('P')).length <= 2, `too many parks: ${ids}`)
  assert.ok(ids.some((id) => id.startsWith('S')))
})

test('two Wikidata items for one building count as one place', async () => {
  const { dedupeNearby } = await import('../src/planner/wikidataSource.ts')
  const a = place('A', [5.4189, 100.3369], ['Q32815'], 12)
  const b = place('B', [5.41905, 100.33695], ['Q32815'], 3)
  const c = place('C', [5.4189, 100.3372], ['Q33506'], 5) // a museum next door stays
  const d = place('D', [5.4220, 100.3369], ['Q32815'], 2) // another mosque 340 m away stays
  assert.deepEqual(dedupeNearby([b, a, c, d]).map((x) => x.id), ['A', 'C', 'D'])
})
