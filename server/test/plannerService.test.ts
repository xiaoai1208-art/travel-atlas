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
  startDate: '2027-04-01', endDate: '2027-04-02', travellers: 2, budget: 5000, currency: 'MYR', preferences: ['history'], keywords: [], pace: 'moderate',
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
  assert.match(visit.notes, /未核实/)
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
