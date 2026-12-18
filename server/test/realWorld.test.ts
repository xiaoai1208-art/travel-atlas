import { test } from 'node:test'
import assert from 'node:assert/strict'
import { legTravel, ruleEngine, scheduleDay } from '../src/planner/ruleEngine.ts'
import { classify, isShowVenue } from '../src/planner/categories.ts'
import { isImplausibleHours, isOpenDuring } from '../src/planner/openingHours.ts'
import { dropClosedPerWikipedia, dropUmbrellas } from '../src/planner/wikidataSource.ts'
import type { Candidate, PlanDay, PlanInput, RestItem, TransferItem, VisitItem, Weather } from '../src/planner/types.ts'

// Real-world limits from the owner's Tokyo 7 + Seoul 3 test (2027-07) and three outside reviews of it.

const tokyo: [number, number] = [35.68, 139.76]

function place(id: string, latlng: [number, number], typeIds: string[], sitelinks = 10, extra: Partial<Candidate> = {}): Candidate {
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
    ...extra,
  }
}

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  destination: { name: '东京', displayName: '日本', countryCode: 'JP', latlng: tokyo, radiusKm: 12, osmUrl: null, wikidataId: null },
  startDate: '2027-07-15',
  endDate: '2027-07-21',
  travellers: 2,
  budget: null,
  currency: 'MYR',
  preferences: [],
  keywords: [],
  pace: 'moderate',
  ...over,
})
const noWeather: Weather = { byDate: {}, forecastUntil: null }
const visits = (d: PlanDay) => d.items.filter((i): i is VisitItem => i.kind === 'visit')
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
const at = (i: number, j: number): [number, number] => [tokyo[0] + i * 0.004, tokyo[1] + j * 0.004]

// A city: temples, shrines, a palace, museums, gardens, a theme park, a mountain, theatres, a market.
const city = (): Candidate[] => [
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => place(`T${i}`, at(i, 0), ['Q5393308'], 30 - i)),
  ...[0, 1, 2, 3].map((i) => place(`S${i}`, at(i, 3), ['Q845945'], 25 - i)),
  ...[0, 1, 2].map((i) => place(`M${i}`, at(0, i + 6), ['Q33506'], 28 - i)),
  ...[0, 1].map((i) => place(`G${i}`, at(5, i + 6), ['Q15835'], 20 - i)),
  place('PAL', at(2, 2), ['Q16560'], 45),
  place('DISNEY', [35.632, 139.88], ['Q2416723'], 40),
  place('RESORT', [35.63, 139.885], ['Q194195', 'Q875157'], 33),
  place('MOUNT', [35.9, 139.4], ['Q46169'], 15),
  place('THEATRE', at(1, 1), ['Q24354'], 40),
  place('MARKET', at(3, 1), ['Q132510'], 12),
  ...[0, 1, 2, 3, 4, 5].map((i) => place(`R${i}`, at(i, 2), ['Q11707'], 0)),
]

test('first and last days are half days by default: arrival around noon, leaving around lunchtime', () => {
  const plan = ruleEngine.plan(input(), city(), noWeather)
  const first = plan.days[0]!
  const last = plan.days[plan.days.length - 1]!
  const arrive = first.items[0] as TransferItem
  assert.equal(arrive.kind, 'transfer')
  assert.equal(arrive.edge, 'arrive')
  assert.equal(arrive.timeKnown, false)
  assert.ok(visits(first).every((v) => toMin(v.start) >= 14 * 60), 'nothing before the afternoon on arrival')
  assert.ok(visits(first).length <= 2)
  const leave = last.items[last.items.length - 1] as TransferItem
  assert.equal(leave.edge, 'leave')
  assert.ok(visits(last).every((v) => toMin(v.end) <= 12 * 60 + 30), 'the last morning ends before leaving')
  assert.ok(visits(last).length <= 2)
  assert.ok(!last.items.some((i) => i.kind === 'meal' && i.meal === 'dinner'), 'no dinner after leaving')
})

test('known flight times shape the first and last day; "full" days stay full', () => {
  const plan = ruleEngine.plan(input({ arriveAt: '07:30', leaveAt: '22:00' }), city(), noWeather)
  const first = plan.days[0]!
  assert.equal((first.items[0] as TransferItem).timeKnown, true)
  assert.ok(visits(first).every((v) => toMin(v.start) >= 9 * 60 + 30))
  const last = plan.days[plan.days.length - 1]!
  const leave = last.items[last.items.length - 1] as TransferItem
  assert.equal(leave.start, '18:30')
  assert.equal(leave.end, '22:00')
  assert.ok(visits(last).every((v) => toMin(v.end) <= 18 * 60 + 30))
  const full = ruleEngine.plan(input({ edgeDays: 'full' }), city(), noWeather)
  assert.ok(!full.days[0]!.arrival && !full.days[full.days.length - 1]!.departure)
})

test('a flight between cities is a travel day: only one or two easy places near the hotel, late in the day', () => {
  const transferIn = { fromName: '东京', toName: '首尔', minutes: 0, km: 1159, mode: 'flight' as const, source: 'estimated' as const }
  const plan = ruleEngine.plan(input({ tripStart: false, transferIn, startDate: '2027-07-22', endDate: '2027-07-24' }), city(), noWeather)
  const day = plan.days[0]!
  const tr = day.items.find((i) => i.kind === 'transfer') as TransferItem
  assert.equal(tr.start, '08:30')
  assert.ok(toMin(tr.end) >= 15 * 60, `the flight day ends ${tr.end}`)
  const v = visits(day)
  assert.ok(v.length <= 2)
  assert.ok(v.every((x) => toMin(x.start) >= toMin(tr.end)))
  assert.ok(!v.some((x) => ['DISNEY', 'MOUNT'].includes(x.candidateId)), 'no theme park or hike on a travel day')
  assert.ok(!day.items.some((i) => i.kind === 'meal' && i.meal === 'lunch'), 'lunch on the way')
})

test('a theme park gets a whole day to itself; the resort umbrella and theatres are not sights', () => {
  const plan = ruleEngine.plan(input(), dropUmbrellas(city()), noWeather)
  const parkDays = plan.days.filter((d) => visits(d).some((v) => v.candidateId === 'DISNEY'))
  assert.equal(parkDays.length, 1)
  assert.deepEqual(visits(parkDays[0]!).map((v) => v.candidateId), ['DISNEY'])
  const park = visits(parkDays[0]!)[0]!
  assert.ok(toMin(park.start) >= 9 * 60 && park.visitMin >= 7 * 60 && park.visitMin <= 8 * 60, 'the park takes the day: from 9:00, at most 8 hours')
  const all = plan.days.flatMap(visits).map((v) => v.candidateId)
  assert.ok(!all.includes('RESORT'))
  assert.ok(!all.includes('THEATRE'))
  assert.ok(isShowVenue(place('x', tokyo, ['Q24354'])))
  assert.ok(!isShowVenue(place('opera', tokyo, ['Q24354', 'Q2319498'])), 'a landmark that is also a theatre stays')
  // Someone who wants a show gets the theatre back.
  const shows = ruleEngine.plan(input({ keywords: ['看歌舞伎'] }), city(), noWeather)
  assert.ok(shows.days.flatMap(visits).some((v) => v.candidateId === 'THEATRE'))
})

test('museums and gardens are not reached after they usually close; recorded hours are respected', () => {
  const plan = ruleEngine.plan(input({ edgeDays: 'full' }), city(), noWeather)
  for (const d of plan.days)
    for (const v of visits(d)) if (/^(M|G)\d$/.test(v.candidateId)) assert.ok(toMin(v.end) <= 17 * 60, `${v.candidateId} ends ${v.end}`)
  // Koishikawa Botanical Garden: 9:00–16:30, closed on Mondays (2027-07-19 is a Monday).
  const garden = place('KOISHIKAWA', at(1, 0), ['Q167346'], 13, { openingHours: 'Tu-Su 09:00-16:30' })
  assert.equal(isOpenDuring(garden.openingHours, '2027-07-19', 10 * 60, 11 * 60), false)
  const monday = scheduleDay([place('A', at(0, 0), ['Q5393308']), garden], 'moderate', [], new Set(), true, '2027-07-19')
  assert.ok(monday.trimmed.includes(garden))
  const late = scheduleDay([place('A', at(0, 0), ['Q33506']), place('B', at(0, 1), ['Q33506']), garden], 'moderate', [], new Set(), true, '2027-07-20')
  const g = late.items.find((i): i is VisitItem => i.kind === 'visit' && i.candidateId === 'KOISHIKAWA')
  if (g) assert.ok(toMin(g.end) <= 16 * 60 + 30, `garden visit ends ${g.end}`)
})

test('every third sightseeing day has a free afternoon, and days hold at most the pace', () => {
  const plan = ruleEngine.plan(input(), dropUmbrellas(city()), noWeather)
  const free = plan.days.filter((d) => d.items.some((i) => i.kind === 'rest' && (i as RestItem).free))
  assert.ok(free.length >= 1)
  for (const d of free) assert.ok(visits(d).every((v) => toMin(v.end) <= 16 * 60))
  for (const d of plan.days) assert.ok(visits(d).length <= 4, `${d.date} has ${visits(d).length} places`)
})

test('hot days keep midday indoors', () => {
  const hot: Weather = { byDate: {}, forecastUntil: null, climateMaxC: 32 }
  const out = [0, 1].map((i) => place(`O${i}`, at(i, 0), ['Q845945'], 20))
  const inside = [0, 1].map((i) => place(`I${i}`, at(i, 1), ['Q5393308'], 20))
  const r = scheduleDay([...out, ...inside], 'moderate', [], new Set(), true, '2027-07-16', undefined, { hot: true })
  const v = r.items.filter((i): i is VisitItem => i.kind === 'visit')
  for (const x of v) {
    const c = [...out, ...inside].find((p) => p.id === x.candidateId)!
    const midday = toMin(x.start) < 15 * 60 && toMin(x.end) > 12 * 60 + 30
    if (midday) assert.ok(c.indoor, `${c.id} outdoors at ${x.start}-${x.end}`)
  }
  const plan = ruleEngine.plan(input({ edgeDays: 'full' }), city(), hot)
  assert.ok(plan.days.every((d) => d.hot))
})

test('the best-known places are never lost because a day ran out of time', () => {
  const plan = ruleEngine.plan(input({ startDate: '2027-07-22', endDate: '2027-07-24' }), city(), noWeather)
  const all = new Set(plan.days.flatMap(visits).map((v) => v.candidateId))
  for (const id of ['PAL', 'T0', 'M0']) assert.ok(all.has(id), `${id} is missing: ${[...all]}`)
})

test('places the traveller does not want are left out', () => {
  const plan = ruleEngine.plan(input({ avoidPlaces: ['pal', 'T0'] }), city(), noWeather)
  const all = plan.days.flatMap(visits).map((v) => v.candidateId)
  assert.ok(!all.includes('PAL') && !all.includes('T0'))
})

test('a market at lunchtime is lunch, and a place visited is never also suggested as a meal', () => {
  const market = place('MARKET', at(3, 1), ['Q132510'], 12)
  const r = scheduleDay([place('A', at(3, 0), ['Q5393308']), place('B', at(3, 0.5), ['Q5393308']), market], 'moderate', [market], new Set(['MARKET']), true, '2027-07-16')
  const m = r.items.find((i): i is VisitItem => i.kind === 'visit' && i.candidateId === 'MARKET')!
  if (toMin(m.start) >= 11 * 60 && toMin(m.start) <= 13 * 60 + 30) {
    assert.equal(m.includesLunch, true)
    assert.ok(!r.items.some((i) => i.kind === 'meal' && i.meal === 'lunch'))
  }
  const plan = ruleEngine.plan(input(), city(), noWeather)
  const visited = new Set(plan.days.flatMap(visits).map((v) => v.candidateId))
  for (const d of plan.days) for (const i of d.items) if (i.kind === 'meal' && i.suggestionId) assert.ok(!visited.has(i.suggestionId))
})

test('big cities suggest public transport for longer legs', () => {
  const a = place('A', at(0, 0), ['Q5393308'])
  const b = place('B', at(10, 10), ['Q5393308'])
  assert.equal(legTravel(a, b, undefined, true).mode, 'transit')
  assert.equal(legTravel(a, b).mode, 'drive')
  assert.equal(legTravel(a, place('C', at(0, 0.5), ['Q5393308']), undefined, true).mode, 'walk')
})

test('impossible opening hours are unknown, never used to plan', () => {
  assert.equal(isImplausibleHours('Su-Sa 15:00-13:00,14:00-17:00'), true)
  assert.equal(isImplausibleHours('Mo-Su 17:00-02:00'), false)
  assert.equal(isImplausibleHours('Mo-Fr 11:00-15:30,17:30-23:30'), false)
  assert.equal(isOpenDuring('Su-Sa 15:00-13:00', '2027-07-23', 12 * 60, 13 * 60), null)
})

test('places closed for good per Wikipedia are dropped (but not rebuilt temples "destroyed in World War II")', async () => {
  const onePiece = place('Q28531358', tokyo, ['Q2416723'], 11, { wikipedia: { zh: null, en: 'https://en.wikipedia.org/wiki/Tokyo_One_Piece_Tower' } })
  const sensoji = place('Q615183', tokyo, ['Q5393308'], 60, { wikipedia: { zh: null, en: 'https://en.wikipedia.org/wiki/Sens%C5%8D-ji' } })
  const fetcher = {
    fetchJson: async () => ({
      data: {
        query: {
          normalized: [{ from: 'Tokyo One Piece Tower', to: 'Tokyo One Piece Tower' }],
          pages: {
            '1': { title: 'Tokyo One Piece Tower', categories: [{ title: 'Category:2020 disestablishments in Japan' }, { title: 'Category:Defunct amusement parks in Japan' }] },
            '2': { title: 'Sensō-ji', categories: [{ title: 'Category:Buildings and structures in Japan destroyed during World War II' }] },
          },
        },
      },
    }),
  }
  const kept = await dropClosedPerWikipedia(fetcher as never, [onePiece, sensoji])
  assert.deepEqual(kept.map((c) => c.id), ['Q615183'])
})
