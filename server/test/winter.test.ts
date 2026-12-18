import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ruleEngine } from '../src/planner/ruleEngine.ts'
import { classify } from '../src/planner/categories.ts'
import { planChecks } from '../src/planner/checks.ts'
import { transferBetween } from '../src/planner/service.ts'
import { publicHolidays } from '../src/services/holidays.ts'
import type { ProviderFetcher } from '../src/providers/fetcher.ts'
import type { Candidate, MealItem, PlanDay, PlanInput, Transfer, VisitItem, Weather } from '../src/planner/types.ts'

// The owner's Finland + Norway test (Helsinki → Rovaniemi → Saariselkä → Tromsø → Oslo, 2027-12-20 → 2028-01-02)
// and the outside review of its handbook: lakes and mountains in the polar night, a summer theme park in
// December, an 830 km winter drive, a 268-minute taxi leg, Christmas closures, filler places.

const rovaniemi: [number, number] = [66.5, 25.73]
const near = (dLat: number, dLng: number): [number, number] => [rovaniemi[0] + dLat, rovaniemi[1] + dLng]

function place(id: string, latlng: [number, number], typeIds: string[], sitelinks = 20, extra: Partial<Candidate> = {}): Candidate {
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
    sourceUrl: `https://www.wikidata.org/wiki/${id}`,
    image: null,
    visitMin: cls.visitMin,
    distanceFromCentreKm: 1,
    ...extra,
  }
}

const candidates = (): Candidate[] => [
  place('SANTA', near(0.07, 0.03), ['Q194195'], 40), // amusement park, no hours known
  place('SUMMERPARK', near(0.01, 0.01), ['Q194195'], 35, { openingHours: 'Aug 31-Sep 13 Sa 13:00-21:00; Oct 12-18 Mo-Su 13:00-22:00' }),
  place('MUSEUM', near(0.002, 0.004), ['Q33506'], 30), // no hours known
  place('MUSEUM2', near(0.004, 0.002), ['Q33506'], 26, { openingHours: 'Tu-Su 10:00-18:00' }),
  place('CHURCH', near(0.003, -0.004), ['Q16970'], 18),
  place('CHURCH2', near(-0.003, 0.006), ['Q16970'], 12),
  place('LAKE', near(0.02, 0.05), ['Q23397'], 10),
  place('BEACH', near(0.01, -0.02), ['Q40080'], 8),
  place('FELL', near(-0.6, 1.2), ['Q8502'], 15), // a mountain about 80 km away
  place('NATPARK', near(0.05, 0.1), ['Q46169'], 22),
  place('FILLER', near(0.001, 0.001), ['Q16970'], 1), // one sitelink: not worth a stop
  place('RESTPH', near(0.001, 0.002), ['Q11707'], 0, { openingHours: 'Mo-Su 11:00-22:00; PH off' }),
  place('REST', near(0.002, 0.001), ['Q11707'], 0, { openingHours: 'Mo-Su 11:00-22:00' }),
]

const longDrive: Transfer = { fromName: '赫尔辛基', toName: '罗瓦涅米', mode: 'flight', minutes: 600, km: 830, source: 'routed', long: true }

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  destination: { name: '罗瓦涅米', displayName: '罗瓦涅米, 芬兰', countryCode: 'FI', latlng: rovaniemi, radiusKm: 8, osmUrl: null, wikidataId: null },
  startDate: '2027-12-22',
  endDate: '2027-12-26',
  travellers: 3,
  budget: null,
  currency: 'MYR',
  preferences: [],
  keywords: [],
  pace: 'moderate',
  tripStart: false,
  tripEnd: false,
  transferIn: longDrive,
  holidays: { '2027-12-24': "Christmas Eve", '2027-12-25': 'Christmas Day', '2027-12-26': "St. Stephen's Day" },
  ...over,
})
// Usual highs on these dates: about −8 °C (no forecast yet, as for a trip a year ahead).
const winter: Weather = { byDate: {}, forecastUntil: null, climateMaxC: -8 }
const visits = (d: PlanDay) => d.items.filter((i): i is VisitItem => i.kind === 'visit').map((v) => v.candidateId)
const used = (days: PlanDay[]) => new Set(days.flatMap(visits))

test('cold, dark season: no lakes, beaches, mountains or national parks, and nothing far from town', () => {
  const plan = ruleEngine.plan(input(), candidates(), winter)
  const all = used(plan.days)
  for (const id of ['LAKE', 'BEACH', 'FELL', 'NATPARK']) assert.ok(!all.has(id), `${id} is not planned in December in Lapland`)
  assert.ok(plan.days.every((d) => d.cold), 'days are marked cold')
})

test('a park whose recorded season is over is not planned; one with unknown hours stays, to be checked', () => {
  const plan = ruleEngine.plan(input(), candidates(), winter)
  const all = used(plan.days)
  assert.ok(!all.has('SUMMERPARK'), 'closed outside its recorded season')
  const checks = planChecks(input(), candidates(), plan)
  assert.ok(all.has('SANTA'), 'unknown hours: kept')
  assert.ok(checks.some((c) => c.kind === 'season_unknown' && c.names?.some((n) => n.en === 'Place SANTA')))
})

test('places with too little behind them are not used as filler', () => {
  const plan = ruleEngine.plan(input(), candidates(), winter)
  assert.ok(!used(plan.days).has('FILLER'))
})

test('an 830 km winter transfer is a travel day, and the check says to book a flight / train / bus', () => {
  const plan = ruleEngine.plan(input(), candidates(), winter)
  const first = plan.days[0]!
  assert.ok(first.bounds, 'a travel day has bounds')
  assert.ok(first.transfer?.long && first.transfer.winter)
  assert.ok(visits(first).length <= 2)
  const checks = planChecks(input(), candidates(), plan)
  const t = checks.find((c) => c.kind === 'long_transfer')
  assert.ok(t && t.day === 0 && t.km === 830 && t.winter)
})

test('a 2 h drive in winter is a travel day with a winter-roads check', () => {
  const drive: Transfer = { fromName: 'A', toName: 'B', mode: 'drive', minutes: 140, km: 160, source: 'routed' }
  const plan = ruleEngine.plan(input({ transferIn: drive }), candidates(), winter)
  assert.ok(plan.days[0]!.bounds)
  assert.ok(planChecks(input({ transferIn: drive }), candidates(), plan).some((c) => c.kind === 'winter_drive' && c.day === 0))
})

test('public holidays: marked on the day, restaurants closed on holidays are not suggested, and the check lists the day', () => {
  const plan = ruleEngine.plan(input(), candidates(), winter)
  const xmas = plan.days.find((d) => d.date === '2027-12-25')!
  assert.equal(xmas.holiday, 'Christmas Day')
  const meals = xmas.items.filter((i): i is MealItem => i.kind === 'meal').map((m) => m.suggestionId)
  assert.ok(!meals.includes('RESTPH'), '"PH off" restaurant is not suggested on Christmas Day')
  assert.equal(plan.days.find((d) => d.date === '2027-12-23')!.holiday, undefined)
  const checks = planChecks(input(), candidates(), plan)
  assert.ok(checks.some((c) => c.kind === 'holiday' && c.date === '2027-12-25'))
})

test('the check lists museums whose hours are unknown, and problems come before things to verify', () => {
  const plan = ruleEngine.plan(input(), candidates(), winter)
  const checks = planChecks(input(), candidates(), plan)
  assert.ok(used(plan.days).has('MUSEUM'))
  assert.ok(checks.some((c) => c.kind === 'no_hours' && c.names?.some((n) => n.en === 'Place MUSEUM')))
  assert.ok(!checks.some((c) => c.kind === 'no_hours' && c.names?.some((n) => n.en === 'Place MUSEUM2')), 'known hours need no check')
  const firstVerify = checks.findIndex((c) => c.level === 'verify')
  assert.ok(firstVerify === -1 || checks.slice(firstVerify).every((c) => c.level === 'verify'))
})

test('the same city in summer: days are not cold, the national park can be planned, a mountain 80 km away is still too far', () => {
  const summer: Weather = { byDate: {}, forecastUntil: null, climateMaxC: 20 }
  const plan = ruleEngine.plan(input({ startDate: '2027-07-12', endDate: '2027-07-18', holidays: {}, transferIn: null }), candidates(), summer)
  assert.ok(!plan.days.some((d) => d.cold))
  assert.ok(used(plan.days).has('NATPARK'))
  assert.ok(!used(plan.days).has('FELL'), 'still too far from town')
})

const fakeFetcher = (routes: Record<string, unknown>) =>
  ({
    fetchJson: async (_p: string, { url }: { url: string }) => {
      const hit = Object.entries(routes).find(([k]) => url.includes(k))
      if (!hit) throw new Error(`unexpected ${url}`)
      return { data: hit[1] }
    },
  }) as unknown as ProviderFetcher

test('a road route over 400 km is a long transfer (flight, night train or bus), with the drive kept for reference', async () => {
  const f = fakeFetcher({ 'geoapify.com/v1/routing': { features: [{ properties: { distance: 830_000, time: 36_000 } }] } })
  const t = await transferBetween(f, { name: '赫尔辛基', displayName: '', countryCode: 'FI', latlng: [60.17, 24.94], radiusKm: 8, osmUrl: null, wikidataId: null }, { name: '罗瓦涅米', displayName: '', countryCode: 'FI', latlng: [66.5, 25.73], radiusKm: 8, osmUrl: null, wikidataId: null })
  assert.equal(t.long, true)
  assert.equal(t.mode, 'flight')
  assert.equal(t.km, 830)
  assert.equal(t.minutes, 600)
})

test('public holidays come from Nager.Date: national public holidays only', async () => {
  const f = fakeFetcher({
    'date.nager.at/api/v3/PublicHolidays/2027/FI': [
      { date: '2027-12-24', localName: 'Jouluaatto', name: 'Christmas Eve', global: true, types: ['Public'] },
      { date: '2027-12-25', localName: 'Joulupäivä', name: 'Christmas Day', global: true, types: ['Public'] },
      { date: '2027-06-01', localName: 'X', name: 'Regional day', global: false, types: ['Public'] },
      { date: '2027-05-01', localName: 'Y', name: 'Bank day', global: true, types: ['Bank'] },
    ],
  })
  assert.deepEqual(await publicHolidays(f, 'FI', 2027), { '2027-12-24': 'Christmas Eve', '2027-12-25': 'Christmas Day' })
})

test('the climate note and holiday survive re-timing the days', () => {
  const plan = ruleEngine.plan(input(), candidates(), winter)
  plan.days[0]!.climate = { minC: -14, maxC: -8, wetDayShare: 0.6, years: [2023, 2024, 2025] }
  const again = ruleEngine.reschedule(input(), candidates(), plan, plan.days.map(visits))
  assert.deepEqual(again.days[0]!.climate, plan.days[0]!.climate)
  assert.equal(again.days.find((d) => d.date === '2027-12-25')!.holiday, 'Christmas Day')
  assert.ok(again.days.every((d) => d.cold))
})

test('stops start on the 5 minutes (no "15:01")', () => {
  const plan = ruleEngine.plan(input({ startDate: '2027-07-12', endDate: '2027-07-18', holidays: {}, transferIn: null }), candidates(), { byDate: {}, forecastUntil: null, climateMaxC: 20 })
  // Real travel times of odd minutes, as after routing.
  const again = ruleEngine.reschedule(input({ startDate: '2027-07-12', endDate: '2027-07-18', holidays: {}, transferIn: null }), candidates(), plan, plan.days.map(visits), () => ({ min: 31, km: 9 }))
  for (const d of again.days)
    for (const it of d.items) if (it.kind === 'visit') assert.equal(Number(it.start.slice(3)) % 5, 0, `${d.date} ${it.start}`)
})
