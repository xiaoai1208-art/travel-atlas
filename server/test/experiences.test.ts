import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrangeBases, auroraAt, daylightNotes, geomagneticLatitude, longHaul, nextOccurrence } from '../src/assistant/timeCheck.ts'
import { assumedStart, fillFromText, mergeBrief } from '../src/assistant/service.ts'
import { monthRange } from '../src/assistant/recommend.ts'
import { emptyBrief } from '../src/assistant/types.ts'
import { placeExtras } from '../src/planner/service.ts'
import { datesBetween } from '../src/planner/ruleEngine.ts'

const TROMSO: [number, number] = [69.65, 18.96]
const ROVANIEMI: [number, number] = [66.5, 25.73]
const LEVI: [number, number] = [67.8, 24.81]
const HELSINKI: [number, number] = [60.17, 24.94]

test('aurora: near the auroral zone and dark nights, computed — July in Lapland is too bright', () => {
  assert.ok(geomagneticLatitude(TROMSO) > 66)
  assert.equal(auroraAt(TROMSO, ['2027-12-28']).chance, 'good')
  assert.equal(auroraAt(TROMSO, ['2027-12-28']).dark, true)
  assert.equal(auroraAt(HELSINKI, ['2027-12-28']).chance, 'sometimes')
  assert.equal(auroraAt([35.68, 139.7], ['2027-12-28']).chance, 'rare')
  // Test case 6 of the report: aurora in Finland in July — the nights are not dark.
  assert.equal(auroraAt(ROVANIEMI, datesBetween('2027-07-10', '2027-07-16')).dark, false)
  assert.equal(auroraAt(ROVANIEMI, ['2027-09-20']).dark, true)
})

test('daylight: polar night in Tromsø and a 2-hour day in Rovaniemi at Christmas', () => {
  const trip = datesBetween('2027-12-20', '2028-01-02')
  assert.deepEqual(daylightNotes('特罗姆瑟', TROMSO, trip), [{ kind: 'polar_night', city: '特罗姆瑟', from: '2027-12-20', to: '2028-01-02' }])
  const rov = daylightNotes('罗瓦涅米', ROVANIEMI, trip)
  assert.equal(rov[0]!.kind, 'short_daylight')
  assert.ok((rov[0] as { hours: number }).hours < 3)
})

test('a date already past is planned the next time it comes round; months and flights estimated', () => {
  assert.equal(nextOccurrence('2026-12-20', '2026-12-21'), '2027-12-20')
  assert.equal(nextOccurrence('2027-03-01', '2026-12-21'), '2027-03-01')
  assert.equal(nextOccurrence('2028-02-29', '2029-01-01'), '2029-02-28')
  assert.equal(assumedStart([7, 8], '2026-12-21'), '2027-07-01')
  assert.equal(assumedStart([12], '2026-12-01'), '2026-12-01')
  assert.equal(assumedStart([6], '2026-12-21', '明年6月中去北欧'), '2027-06-15')
  assert.deepEqual(monthRange(2, '2026-12-21'), { start: '2027-02-01', end: '2027-02-28' })
  const far = longHaul({ name: '吉隆坡', latlng: [3.14, 101.69] }, { name: '罗瓦涅米', latlng: ROVANIEMI })
  assert.equal(far?.kind, 'long_haul')
  assert.ok((far as { hours: number }).hours >= 13)
  assert.equal(longHaul({ name: '吉隆坡', latlng: [3.14, 101.69] }, { name: '新加坡', latlng: [1.35, 103.82] }), null)
})

test('bases: Christmas falls in the Christmas base, no move on a holiday, one country together', () => {
  const trip = datesBetween('2027-12-20', '2028-01-02')
  const holidays: Record<string, string> = { '12-24': 'Christmas Eve', '12-25': 'Christmas Day', '12-26': "St. Stephen's Day", '12-31': "New Year's Eve", '01-01': "New Year's Day" }
  const holidayOf = (_c: string | null, d: string) => holidays[d.slice(5)] ?? null
  // The AI's order put Norway first and gave Lapland too few days before Christmas.
  const r = arrangeBases(
    [
      { name: 'Tromsø', country: 'NO', days: 6, covers: [3, 4, 5], latlng: TROMSO },
      { name: 'Rovaniemi', country: 'FI', days: 4, covers: [0, 1], latlng: ROVANIEMI },
      { name: 'Levi', country: 'FI', days: 4, covers: [2], latlng: LEVI },
    ],
    trip,
    [{ index: 0, kind: 'christmas' }],
    holidayOf,
  )
  assert.deepEqual(r.misplaced, [])
  assert.deepEqual(r.moved, [])
  const rov = r.bases.find((x) => x.name === 'Rovaniemi')!
  assert.ok(rov.start <= '2027-12-24' && rov.end >= '2027-12-25')
  // Finland's two bases next to each other, Norway at one end.
  const order = r.bases.map((x) => x.country)
  assert.ok(order.join() === 'FI,FI,NO' || order.join() === 'NO,FI,FI')
  assert.equal(r.bases.reduce((n, x) => n + x.days, 0), trip.length)
  for (const x of r.bases.slice(1)) assert.equal(holidayOf(null, x.start), null)
})

test('must-dos get a day in their base (Christmas on the 24th), aurora evenings in the dark base', () => {
  const dates = datesBetween('2027-12-20', '2027-12-27')
  const plan = { days: dates.map((date, i) => ({ date, segment: i < 5 ? 0 : 1 })) } as unknown as Parameters<typeof placeExtras>[1]
  placeExtras(
    {
      extras: [
        { segment: 0, need: '圣诞老人村', kind: 'christmas' },
        { segment: 0, need: '驯鹿雪橇', kind: 'reindeer' },
        { segment: 1, need: '观鲸', kind: 'whales' },
      ],
      auroraSegments: [1],
    },
    plan,
  )
  const days = plan.days as Array<{ date: string; extras?: Array<{ need: string }>; aurora?: boolean }>
  assert.deepEqual(days.find((d) => d.extras?.some((x) => x.need === '圣诞老人村'))!.date, '2027-12-24')
  const reindeer = days.find((d) => d.extras?.some((x) => x.need === '驯鹿雪橇'))!
  assert.notEqual(reindeer.date, '2027-12-20') // not the arrival day
  assert.ok(days.slice(5).some((d) => d.extras?.some((x) => x.need === '观鲸')))
  assert.deepEqual(days.map((d) => !!d.aurora), [false, false, false, false, false, true, true, false])
})

test('brief keeps every must-do, its kind and the countries, also when a turn forgets some', () => {
  const b = mergeBrief(emptyBrief(), {
    countries: ['no', 'FI', 'XX'],
    experiences: [
      { need: '极光', kind: 'aurora', top: true },
      { need: '观鲸', kind: 'whales' },
      { need: '海钓', kind: 'nonsense' as never },
    ],
    months: [12, 13 as never],
    budgetIncludesFlights: false,
    audience: 'young',
  })
  assert.deepEqual(b.countries, ['NO', 'FI'])
  assert.equal(b.countryCode, 'NO')
  assert.deepEqual(b.experiences, [{ need: '极光', kind: 'aurora', top: true }, { need: '观鲸', kind: 'whales' }, { need: '海钓', kind: 'other' }])
  assert.deepEqual(b.months, [12])
  assert.equal(b.budgetIncludesFlights, false)
  const later = mergeBrief(b, { experiences: [{ need: '滑雪', kind: 'skiing' }] })
  assert.deepEqual(later.experiences!.map((e) => e.need), ['滑雪', '极光', '观鲸', '海钓'])
})

test('the basics written plainly are read from the text when the model leaves them out', () => {
  const b = fillFromText(mergeBrief(emptyBrief(), { countries: ['NO', 'FI'] }), '12月20日出发，挪威、芬兰各7天，3个人，预算每人12000马币。', '2026-12-21')
  assert.equal(b.startDate, '2026-12-20') // just past: kept, so the app asks about the year
  assert.equal(b.days, 14)
  assert.equal(b.endDate, '2027-01-02')
  assert.equal(b.travellers, 3)
  assert.deepEqual([b.budget, b.budgetBasis, b.currency], [12000, 'per_person', 'MYR'])
  const e = fillFromText(emptyBrief(), 'Tokyo 5 days from 3 March, 2 people, budget 3000 USD in total', '2026-12-21')
  assert.deepEqual([e.startDate, e.days, e.travellers, e.budget, e.budgetBasis, e.currency], ['2027-03-03', 5, 2, 3000, 'total', 'USD'])
  assert.deepEqual(fillFromText(emptyBrief(), '七八月的首尔和东京有什么必玩的', '2026-12-21').months, [7, 8])
  // What the model did fill is kept.
  assert.equal(fillFromText({ ...emptyBrief(), travellers: 4 }, '3个人', '2026-12-21').travellers, 4)
})
