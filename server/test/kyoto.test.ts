import { test } from 'node:test'
import assert from 'node:assert/strict'
import { legTravel, scoreCandidate } from '../src/planner/ruleEngine.ts'
import { classify } from '../src/planner/categories.ts'
import { planChecks } from '../src/planner/checks.ts'
import { asksForFlightTimes, wantsFewerCrowds } from '../src/assistant/service.ts'
import type { Candidate, Plan, PlanInput } from '../src/planner/types.ts'

// The owner's Kyoto test (2026-12-18): transit suggested for a 0.5 km hop, temples without hours missing
// from the check, "人少一点" not followed, the summary asking for flight times already given.

function place(id: string, latlng: [number, number], typeIds: string[], sitelinks: number, extra: Partial<Candidate> = {}): Candidate {
  const cls = classify(typeIds)
  return {
    id,
    name: { zh: `地点${id}`, en: `Place ${id}` },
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
    sourceUrl: '',
    image: null,
    visitMin: cls.visitMin,
    distanceFromCentreKm: 1,
    ...extra,
  }
}

const chionin = place('CHIONIN', [35.0053, 135.7832], ['Q44539'], 30)
const kodaiji = place('KODAIJI', [35.0006, 135.7809], ['Q44539'], 25)

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  destination: { name: '京都市', displayName: '京都市, 日本', countryCode: 'JP', latlng: [35.0116, 135.7681], radiusKm: 8, osmUrl: null, wikidataId: null },
  startDate: '2027-04-10',
  endDate: '2027-04-12',
  travellers: 2,
  budget: null,
  currency: 'MYR',
  preferences: [],
  keywords: [],
  pace: 'moderate',
  ...over,
})

test('0.5 km apart: walk, even when the car route is long (one-way lanes)', () => {
  // Geoapify's car route between the two: 2.4 km, 9 min.
  const leg = legTravel(chionin, kodaiji, () => ({ min: 9, km: 2.4 }), true)
  assert.equal(leg.mode, 'walk')
  assert.ok(leg.min <= 12, `${leg.min} min`)
  // About 1 km apart: still a walk.
  const near = place('N', [35.0143, 135.7832], ['Q44539'], 10)
  assert.equal(legTravel(chionin, near, () => ({ min: 8, km: 2.6 }), true).mode, 'walk')
  // 3 km apart: public transport.
  const far = place('F', [35.0323, 135.7832], ['Q44539'], 10)
  assert.equal(legTravel(chionin, far, () => ({ min: 12, km: 3.4 }), true).mode, 'transit')
})

test('fewer crowds: the busiest sights rank below quieter, still-notable ones', () => {
  const famous = place('FAMOUS', [35.0, 135.78], ['Q44539'], 60)
  const mid = place('MID', [35.0, 135.78], ['Q44539'], 8)
  const offbeat = input({ popularity: 'offbeat' })
  assert.ok(scoreCandidate(mid, offbeat) > scoreCandidate(famous, offbeat))
  assert.ok(scoreCandidate(mid, offbeat) > scoreCandidate(chionin, offbeat), 'a 30-language temple ranks below an 8-language one')
  assert.ok(scoreCandidate(famous, input()) > scoreCandidate(mid, input()), 'without the wish, fame still counts')
})

test('"人少一点" and similar wishes are recognised', () => {
  for (const t of ['想去人少一点的地方', '避开人潮', '不要太挤', 'somewhere less crowded', 'we want to avoid the crowds']) assert.ok(wantsFewerCrowds(t), t)
  for (const t of ['想去有名的景点', '3个人去京都', 'famous temples']) assert.ok(!wantsFewerCrowds(t), t)
})

test('the summary must not ask for flight times that were given', () => {
  assert.ok(asksForFlightTimes('因航班时间未知，首尾两日行程较短，您可以随时补充航班时间以便微调。'))
  assert.ok(asksForFlightTimes('欢迎告诉我航班时间'))
  assert.ok(asksForFlightTimes('Share your flight times and I will adjust the first day.'))
  assert.ok(!asksForFlightTimes('第一天 12:00 落地后约两小时进城，下午从知恩院开始。'))
  assert.ok(!asksForFlightTimes('The first day starts after you land at 12:00.'))
})

test('the check lists every place without opening hours — temples too — but not districts or streets', () => {
  const museum = place('MUSEUM', [35.0, 135.76], ['Q33506'], 12)
  const street = place('STREET', [35.0, 135.77], ['Q79007'], 9)
  const withHours = place('HOURS', [35.0, 135.75], ['Q44539'], 9, { openingHours: 'Mo-Su 09:00-16:00' })
  const all = [chionin, kodaiji, museum, street, withHours]
  const plan: Plan = {
    days: [
      {
        date: '2027-04-10',
        weather: null,
        rainy: false,
        warnings: [],
        items: all.map((c, i) => ({ kind: 'visit' as const, candidateId: c.id, start: `${String(9 + i).padStart(2, '0')}:00`, end: `${String(9 + i).padStart(2, '0')}:45`, visitMin: 45, legKm: null })),
      },
    ],
    warnings: [],
  } as unknown as Plan
  const noHours = planChecks(input(), all, plan).find((c) => c.kind === 'no_hours')
  assert.deepEqual(noHours?.names?.map((n) => n.en).sort(), ['Place CHIONIN', 'Place KODAIJI', 'Place MUSEUM'])
})
