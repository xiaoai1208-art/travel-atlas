import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checksForTrip } from '../src/planner/checks.ts'
import type { PlanCheck } from '../src/planner/checks.ts'
import { localLanguageOf, tripLocalNames } from '../src/services/localNames.ts'
import type { ProviderFetcher } from '../src/providers/fetcher.ts'
import type { TripDetail } from '../src/repos/trips.ts'

// The owner's Vietnam test (2026-12-21): a handbook still saying "compare flights" after the flight was
// booked, and addresses a Vietnamese taxi driver cannot read.

const act = (over: Record<string, unknown>) => ({ externalId: null, latlng: null, transportMode: null, title: '', createdAt: 't0', updatedAt: 't0', ...over })

test('the printed check drops what the traveller has dealt with', () => {
  const checks: PlanCheck[] = [
    { level: 'verify', kind: 'flight_time', day: 0 },
    { level: 'verify', kind: 'long_transfer', day: 3, from: '河内', to: '岘港市', km: 760 },
    { level: 'verify', kind: 'long_transfer', day: 6, from: '岘港市', to: '胡志明市', km: 960 },
    { level: 'verify', kind: 'holiday', day: 1, holiday: 'X', names: [{ zh: '甲', en: 'A' }, { zh: '乙', en: 'B' }], ids: ['Q1', 'Q2'] },
    { level: 'verify', kind: 'no_hours', day: null, names: [{ zh: '甲', en: 'A' }, { zh: '丙', en: 'C' }], ids: ['Q1', 'Q3'] },
  ]
  const days = [
    { activities: [act({ title: '航班落地，前往河内', transportMode: 'flight' }), act({ externalId: 'Q1', latlng: [21, 105] })] },
    { activities: [act({ externalId: 'Q1', latlng: [21, 105] })] },
    { activities: [] },
    // Booked: the planner's "compare flight / train / bus" entry was edited into a flight.
    { activities: [act({ title: '前往岘港市', transportMode: 'flight', updatedAt: 't1' })] },
    { activities: [] },
    { activities: [] },
    // Not yet: the planner's entry is still there, untouched.
    { activities: [act({ title: '前往胡志明市', transportMode: 'other' })] },
  ] as Parameters<typeof checksForTrip>[1]
  const out = checksForTrip(checks, days)
  assert.deepEqual(
    out.map((c) => `${c.kind}:${c.day}`),
    ['long_transfer:6', 'holiday:1', 'no_hours:null'],
  )
  assert.deepEqual(out.find((c) => c.kind === 'holiday')?.ids, ['Q1'], 'B was taken out of the trip')
  assert.deepEqual(out.find((c) => c.kind === 'no_hours')?.ids, ['Q1'])
})

test('local language per country', () => {
  assert.equal(localLanguageOf('VN'), 'vi')
  assert.equal(localLanguageOf('jp'), 'ja')
  assert.equal(localLanguageOf(null), null)
})

test('each place as written locally: Wikidata label, else the map name right there; address only when close', async () => {
  const urls: string[] = []
  const fetcher = {
    fetchJson: async (_p: string, { url }: { url: string }) => {
      urls.push(url)
      if (url.includes('wikidata')) return { data: { entities: { Q1: { labels: { vi: { value: 'Nhà hát Múa rối Thăng Long' } } } } } }
      if (url.includes('lat=21.030000')) return { data: { results: [{ name: 'Nhà hát', formatted: '57B Đinh Tiên Hoàng, Hoàn Kiếm, Hà Nội', distance: 12, country_code: 'vn' }] } }
      if (url.includes('lat=21.040000')) return { data: { results: [{ name: 'Phở Gia Truyền', formatted: '49 Bát Đàn, Hoàn Kiếm, Hà Nội', distance: 8, country_code: 'vn' }] } }
      return { data: { results: [{ name: 'Somewhere else', formatted: 'far away', distance: 900, country_code: 'vn' }] } }
    },
  } as unknown as ProviderFetcher
  const trip = {
    countryCode: 'VN',
    days: [
      {
        activities: [
          { id: 'a', externalId: 'Q1', latlng: [21.03, 105.85] },
          { id: 'b', externalId: 'geo:x', latlng: [21.04, 105.85] },
          { id: 'c', externalId: 'Q9', latlng: [21.05, 105.85] },
          { id: 'd', externalId: null, latlng: null },
        ],
      },
    ],
  } as unknown as TripDetail
  const r = await tripLocalNames(fetcher, trip)
  assert.deepEqual(r.places.a, { name: 'Nhà hát Múa rối Thăng Long', address: '57B Đinh Tiên Hoàng, Hoàn Kiếm, Hà Nội' })
  assert.deepEqual(r.places.b, { name: 'Phở Gia Truyền', address: '49 Bát Đàn, Hoàn Kiếm, Hà Nội' })
  assert.equal(r.places.c, undefined, 'nothing close by and no local label: nothing printed')
  assert.ok(urls.filter((u) => u.includes('geocode/reverse')).every((u) => u.includes('lang=vi')))
})

import { testDb } from './helpers.ts'
import { createActivity, createTrip } from '../src/repos/trips.ts'
import { budgetSummary, createExpense, settle } from '../src/repos/expenses.ts'

test('costs typed on the itinerary count in the budget (planned), and the forecast includes unpaid ones', () => {
  const db = testDb()
  const t = createTrip(db, { name: '越南', destinationName: '河内', countryCode: 'VN', startDate: '2027-01-10', endDate: '2027-01-19', travellers: 3, budget: 36000, currency: 'MYR' })
  createActivity(db, t.id, t.days[6]!.id, { title: '住宿：Ho Chi Minh hotel', cost: 900, costCurrency: 'MYR', nights: 3 })
  createActivity(db, t.id, t.days[3]!.id, { title: '前往岘港市', transportMode: 'flight', cost: 450, costCurrency: 'MYR' })
  createExpense(db, t.id, { title: 'Hanoi hotel', category: 'accommodation', planned: 600, actual: 600, currency: 'MYR', payer: 'A', shared: true }, null)
  // Recorded as an expense already: not counted twice.
  createActivity(db, t.id, t.days[0]!.id, { title: '住宿：Hanoi hotel', cost: 600, costCurrency: 'MYR' })
  const s = budgetSummary(db, t.id)
  const fromTrip = s.expenses.filter((e) => e.fromItinerary)
  assert.deepEqual(fromTrip.map((e) => [e.category, e.planned]).sort(), [['accommodation', 900], ['flights', 450]])
  assert.equal(s.plannedTotal, 1950)
  assert.equal(s.forecastTotal, 1950, '600 paid + 900 + 450 planned')
})

test('settling up: who pays whom, with travellers who never paid', () => {
  const r = settle(
    [
      { payer: 'A', shared: true, actualInTrip: 2364 },
      { payer: 'B', shared: true, actualInTrip: 2076 },
      { payer: 'C', shared: true, actualInTrip: 182 },
      { payer: 'C', shared: false, actualInTrip: 500 },
    ],
    3,
  )!
  assert.equal(r.share, 1540.67)
  assert.deepEqual(r.transfers, [
    { from: 'C', to: 'A', amount: 823.33 },
    { from: 'C', to: 'B', amount: 535.33 },
  ])
  const two = settle([{ payer: 'A', shared: true, actualInTrip: 300 }], 3)!
  assert.equal(two.unnamed, 2)
  assert.deepEqual(two.transfers.map((x) => [x.from, x.to, x.amount]), [['#1', 'A', 100], ['#2', 'A', 100]])
})

import { notAMeal } from '../src/planner/ruleEngine.ts'
import { wantsStays } from '../src/assistant/service.ts'

test('shops and wholesale markets are not meals; a plain market is lunch only', () => {
  const c = (en: string, typeIds: string[] = ['osm:restaurant']) => ({ name: { zh: null, en }, typeIds })
  assert.ok(notAMeal(c('iVegan Supershop')))
  assert.ok(notAMeal(c('Kim Bien wholesale market')))
  assert.ok(notAMeal(c('Co.op Mart')))
  assert.ok(!notAMeal(c('Phở Gia Truyền')))
  assert.ok(!notAMeal(c('Bến Thành Market', ['Q330284']), 'lunch'))
  assert.ok(notAMeal(c('Bến Thành Market', ['Q330284']), 'dinner'))
  assert.ok(!notAMeal(c('Night market', ['Q1962840']), 'dinner'))
})

test('"住宿也帮我安排" asks for stays', () => {
  for (const t of ['住宿也帮我安排', '帮我找酒店', '酒店也推荐一下', 'please find us hotels too', 'suggest places to stay']) assert.ok(wantsStays(t), t)
  for (const t of ['我们住在朋友家', '3个人去越南', 'the hotel is booked already']) assert.ok(!wantsStays(t), t)
})
