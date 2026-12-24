import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testDb } from './helpers.ts'
import { ruleEngine } from '../src/planner/ruleEngine.ts'
import { classify } from '../src/planner/categories.ts'
import { applyPlan, editPlan, getPlan, listPlans, regenerateDay } from '../src/planner/service.ts'
import { getTripDetail } from '../src/repos/trips.ts'
import type { ProviderFetcher } from '../src/providers/fetcher.ts'
import type { Candidate, PlanInput } from '../src/planner/types.ts'

const noNetwork = {
  fetchJson: () => {
    throw new Error('no network in tests')
  },
} as unknown as ProviderFetcher

function place(id: string, latlng: [number, number], typeIds: string[]): Candidate {
  const cls = classify(typeIds)
  return {
    id, name: { zh: `地点${id}`, en: `Place ${id}` }, description: { zh: '描述', en: 'desc' }, latlng,
    categories: cls.categories, typeIds, indoor: cls.indoor, mealOnly: cls.mealOnly, sitelinks: 10, whs: false,
    website: null, address: null, wikipedia: { zh: null, en: null }, sourceUrl: `https://www.wikidata.org/wiki/${id}`,
    image: null, visitMin: cls.visitMin, distanceFromCentreKm: 1,
  }
}

const input: PlanInput = {
  destination: { name: '京都', displayName: '京都, 日本', countryCode: 'JP', latlng: [35, 135.75], radiusKm: 8, osmUrl: null, wikidataId: null },
  startDate: '2027-04-01', endDate: '2027-04-02', travellers: 2, budget: 5000, currency: 'MYR', preferences: ['history'], keywords: [], pace: 'moderate', edgeDays: 'full',
}

function seed() {
  const db = testDb()
  const candidates = [
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => place(`Q${i}`, [35 + i * 0.002, 135.75 + (i % 2) * 0.05], ['Q5393308'])),
    place('Q100', [35.004, 135.75], ['Q11707']),
  ]
  const plan = ruleEngine.plan(input, candidates, { byDate: {}, forecastUntil: null })
  const t = new Date().toISOString()
  db.prepare('INSERT INTO planner_plans (id, engine, input, candidates, plan, trip_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'p1', 'rules', JSON.stringify(input), JSON.stringify(candidates), JSON.stringify(plan), null, t, t,
  )
  return db
}

test('plan view lists used places and alternatives', () => {
  const db = seed()
  const v = getPlan(db, 'p1')
  assert.equal(v.engine.kind, 'rule-based')
  assert.equal(v.plan.days.length, 2)
  assert.ok(v.alternatives.length > 0)
  for (const id of v.alternatives) assert.ok(v.places[id])
  assert.equal(listPlans(db)[0].destination, '京都')
})

test('save as trip creates an editable trip with honest provenance', () => {
  const db = seed()
  const { tripId } = applyPlan(db, 'p1', { lang: 'zh' })
  const trip = getTripDetail(db, tripId)
  assert.equal(trip.days.length, 2)
  const acts = trip.days.flatMap((d) => d.activities)
  const visit = acts.find((a) => a.externalId === 'Q1' || a.externalId?.startsWith('Q'))!
  assert.equal(visit.durationProvenance, 'estimated')
  assert.equal(visit.costProvenance, 'unavailable')
  assert.equal(visit.sourceProvider, 'wikidata')
  // The planner's caveats are app facts (read-only), apart from the traveller's own notes.
  assert.match(visit.info, /未核实/)
  assert.equal(visit.notes, '')
  assert.ok(acts.some((a) => a.title.startsWith('午餐')))
  assert.ok(acts.some((a) => a.title.startsWith('晚餐')))
  assert.equal(getPlan(db, 'p1').tripId, tripId)
})

test('manual edit and regenerate persist', async () => {
  const db = seed()
  const before = getPlan(db, 'p1')
  const day0 = before.plan.days[0].items.filter((i) => i.kind === 'visit').map((i) => (i as { candidateId: string }).candidateId)
  const edited = await editPlan(db, noNetwork, 'p1', [[...day0].reverse(), [before.alternatives[0]]])
  const v0 = edited.plan.days[0].items.filter((i) => i.kind === 'visit').map((i) => (i as { candidateId: string }).candidateId)
  assert.deepEqual(v0, [...day0].reverse())
  const regen = await regenerateDay(db, noNetwork, 'p1', 1, 2)
  assert.ok(regen.plan.days[1].items.some((i) => i.kind === 'visit'))
  await assert.rejects(() => editPlan(db, noNetwork, 'p1', [[]]), /One list of places per day/)
})

test('multi-city plans: regenerating a day only uses that city and keeps segment info', async () => {
  const db = testDb()
  const kyoto = [1, 2, 3, 4, 5, 6].map((i) => ({ ...place(`Q${i}`, [35 + i * 0.002, 135.75], ['Q5393308']), segment: 0 }))
  const osaka = [11, 12, 13, 14, 15, 16].map((i) => ({ ...place(`Q${i}`, [34.69 + (i - 10) * 0.002, 135.5], ['Q5393308']), segment: 1 }))
  const segInput = {
    ...input,
    endDate: '2027-04-02',
    segments: [
      { destination: { ...input.destination, name: '京都' }, startDate: '2027-04-01', endDate: '2027-04-01' },
      { destination: { ...input.destination, name: '大阪', latlng: [34.69, 135.5] as [number, number] }, startDate: '2027-04-02', endDate: '2027-04-02' },
    ],
  }
  const d1 = ruleEngine.plan({ ...segInput, segments: undefined, endDate: '2027-04-01' }, kyoto, { byDate: {}, forecastUntil: null }).days[0]
  const d2 = ruleEngine.plan({ ...segInput, segments: undefined, startDate: '2027-04-02', destination: segInput.segments[1].destination }, osaka, { byDate: {}, forecastUntil: null }).days[0]
  const plan = { engine: { id: 'rules', version: 1 }, days: [{ ...d1, segment: 0 }, { ...d2, segment: 1, warnings: ['city_transfer', ...d2.warnings] }], warnings: [], bufferMin: 30 }
  const t = new Date().toISOString()
  db.prepare('INSERT INTO planner_plans (id, engine, input, candidates, plan, trip_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'm1', 'rules', JSON.stringify(segInput), JSON.stringify([...kyoto, ...osaka]), JSON.stringify(plan), null, t, t,
  )
  const next = await regenerateDay(db, noNetwork, 'm1', 1, 3)
  const ids = next.plan.days[1].items.filter((i) => i.kind === 'visit').map((i) => (i as { candidateId: string }).candidateId)
  assert.ok(ids.length > 0 && ids.every((id) => Number(id.slice(1)) > 10), `day 2 must stay in Osaka: ${ids}`)
  assert.equal(next.plan.days[1].segment, 1)
  assert.ok(next.plan.days[1].warnings.includes('city_transfer'))
  const edited = await editPlan(db, noNetwork, 'm1', [['Q1'], ids])
  assert.equal(edited.plan.days[0].segment, 0)
  assert.ok(edited.plan.days[1].warnings.includes('city_transfer'))
})

test('a trip saved in Chinese also carries the app text in English, for the English handbook', () => {
  const db = seed()
  const { tripId } = applyPlan(db, 'p1', { lang: 'zh' })
  const trip = getTripDetail(db, tripId)
  const acts = trip.days.flatMap((d) => d.activities)
  const visit = acts.find((a) => a.sourceProvider === 'wikidata')!
  assert.equal(visit.alt?.lang, 'en')
  assert.match(visit.alt?.title ?? '', /Place Q/)
  assert.match(visit.alt?.info ?? '', /not verified/i)
  assert.doesNotMatch(visit.alt?.info ?? '', /[\u4e00-\u9fff]/, 'no Chinese in the English copy')
  const lunch = acts.find((a) => a.title.startsWith('午餐'))!
  assert.match(lunch.alt?.title ?? '', /^Lunch/)
  assert.equal(trip.notesAlt?.lang, 'en')
  assert.doesNotMatch(trip.notesAlt?.notes ?? '', /[\u4e00-\u9fff]/)
})

test('"add 2 temples on day 2" finds real temples of that city that are not in the plan yet', async () => {
  const { placesToAdd } = await import('../src/assistant/service.ts')
  const db = seed()
  const extra = [place('Q200', [35.01, 135.76], ['Q44539']), place('Q201', [35.012, 135.762], ['Q44539'])]
  extra[0]!.name = { zh: '东寺', en: 'Tō-ji' }
  extra[1]!.name = { zh: '西本愿寺', en: 'Nishi Hongan-ji' }
  const row = db.prepare('SELECT candidates FROM planner_plans WHERE id = ?').get('p1') as { candidates: string }
  const all = [...(JSON.parse(row.candidates) as Candidate[]), ...extra]
  db.prepare('UPDATE planner_plans SET candidates = ? WHERE id = ?').run(JSON.stringify(all), 'p1')
  const view = getPlan(db, 'p1')
  const picks = placesToAdd(view, all, 1, ['寺庙'], 2, [])
  assert.deepEqual(picks.map((c) => c.id).sort(), ['Q200', 'Q201'])
  assert.deepEqual(placesToAdd(view, all, 1, ['寺庙'], 2, ['东寺']).map((c) => c.id), ['Q201'], 'a place the traveller dropped is not added back')
})

test('places added to a day go where they are open — a temple is never put at 19:55', async () => {
  const { fitIntoDay } = await import('../src/planner/service.ts')
  const db = seed()
  const view = getPlan(db, 'p1')
  const lists = view.plan.days.map((d) => d.items.filter((i) => i.kind === 'visit').map((i) => (i as { candidateId: string }).candidateId))
  const extra = place('Q300', [35.006, 135.751], ['Q5393308'])
  const row = db.prepare('SELECT candidates FROM planner_plans WHERE id = ?').get('p1') as { candidates: string }
  db.prepare('UPDATE planner_plans SET candidates = ? WHERE id = ?').run(JSON.stringify([...(JSON.parse(row.candidates) as Candidate[]), extra]), 'p1')
  const fit = fitIntoDay(db, 'p1', lists, 0, ['Q300'])
  if (fit.placed.length) {
    const plan = ruleEngine.reschedule(input, [...(JSON.parse(row.candidates) as Candidate[]), extra], view.plan, lists.map((l, i) => (i === 0 ? fit.order : l)))
    const v = plan.days[0]!.items.find((i) => i.kind === 'visit' && (i as { candidateId: string }).candidateId === 'Q300') as { end: string }
    assert.ok(v.end <= '17:00', `ends ${v.end}`)
  } else assert.deepEqual(fit.left, ['Q300'], 'a day with no daytime room says so instead')
})
