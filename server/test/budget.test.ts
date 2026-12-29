import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testDb } from './helpers.ts'
import { createTrip, updateTrip } from '../src/repos/trips.ts'
import { budgetSummary, createExpense, deleteExpense, listExpenses, updateExpense } from '../src/repos/expenses.ts'
import { addChecklistTemplate, createChecklistItem, deleteChecklistItem, listChecklist, moveChecklistItem, updateChecklistItem } from '../src/repos/checklist.ts'
import { getRate } from '../src/services/fx.ts'
import type { ProviderFetcher } from '../src/providers/fetcher.ts'

function trip(db: ReturnType<typeof testDb>) {
  return createTrip(db, { name: '东京', destinationName: '东京', startDate: '2027-01-10', endDate: '2027-01-14', travellers: 2, budget: 5000, currency: 'MYR' })
}
const jpy = { base: 'JPY', quote: 'MYR', rate: 0.03, date: '2027-01-09', provider: 'frankfurter' as const }

test('budget totals: planned, actual, remaining, per person / day, categories, days, payers', () => {
  const db = testDb()
  const t = trip(db)
  createExpense(db, t.id, { title: '机票', category: 'flights', planned: 1500, actual: 1400, currency: 'MYR', payer: 'A', spentOn: '2027-01-10' }, null)
  createExpense(db, t.id, { title: '酒店', category: 'accommodation', planned: 2000, actual: null, currency: 'MYR' }, null)
  createExpense(db, t.id, { title: '拉面', category: 'food', planned: null, actual: 3000, currency: 'JPY', payer: 'B', spentOn: '2027-01-11', shared: true }, jpy)
  const s = budgetSummary(db, t.id)
  assert.equal(s.plannedTotal, 3500)
  assert.equal(s.actualTotal, 1490) // 1400 + 3000 × 0.03
  assert.equal(s.remaining, 3510)
  assert.equal(s.forecastTotal, 3590) // 1500 (paid 1400 of a 1500 plan: counted at the plan, like a deposit) + 2000 (not paid yet) + 90
  assert.equal(s.perPerson, 745)
  assert.equal(s.perDay, 298)
  assert.equal(s.sharedTotal, 90)
  assert.deepEqual(s.byCategory.map((c) => c.category), ['flights', 'accommodation', 'food'])
  assert.deepEqual(s.byDay.map((d) => d.date), ['2027-01-10', '2027-01-11', null])
  assert.deepEqual(s.byPayer, [{ payer: 'A', paid: 1400 }, { payer: 'B', paid: 90 }])
  const ramen = s.expenses.find((e) => e.title === '拉面')!
  assert.equal(ramen.converted, 'rate')
  assert.equal(ramen.fx?.date, '2027-01-09')
})

test('missing rates are left out of totals and counted; a changed trip currency marks conversions stale', () => {
  const db = testDb()
  const t = trip(db)
  createExpense(db, t.id, { title: 'x', category: 'other', actual: 100, currency: 'XYZ' }, null)
  createExpense(db, t.id, { title: 'y', category: 'food', actual: 1000, currency: 'JPY' }, jpy)
  let s = budgetSummary(db, t.id)
  assert.equal(s.unconverted, 1)
  assert.equal(s.actualTotal, 30)
  updateTrip(db, t.id, { currency: 'SGD' })
  s = budgetSummary(db, t.id)
  assert.equal(s.stale, 1)
  assert.equal(s.unconverted, 2)
})

test('expense edit / delete and validation', () => {
  const db = testDb()
  const t = trip(db)
  const e = createExpense(db, t.id, { title: '门票', category: 'attractions', planned: 100, currency: 'MYR' }, null)
  const u = updateExpense(db, t.id, e.id, { actual: 80, title: '门票（实际）' })
  assert.equal(u.actual, 80)
  assert.equal(u.planned, 100)
  assert.throws(() => createExpense(db, t.id, { title: 'z', category: 'other', planned: null, actual: null, currency: 'MYR' }, null), /planned or an actual/)
  assert.throws(() => updateExpense(db, t.id, e.id, { planned: null, actual: null }), /planned or an actual/)
  deleteExpense(db, t.id, e.id)
  assert.equal(listExpenses(db, t.id).length, 0)
})

test('Frankfurter v2 rates: latest for future dates, historical for past ones, null when unsupported', async () => {
  const urls: string[] = []
  const fetcher = {
    fetchJson: async (_id: string, req: { url: string }) => {
      urls.push(req.url)
      return { data: req.url.includes('quotes=ZZZ') ? [] : [{ date: '2026-11-27', base: 'JPY', quote: 'MYR', rate: 0.0258 }] }
    },
  } as unknown as ProviderFetcher
  const past = await getRate(fetcher, 'JPY', 'MYR', '2026-11-28')
  assert.equal(past?.date, '2026-11-27')
  assert.match(urls[0], /date=2026-11-28/)
  await getRate(fetcher, 'JPY', 'MYR', '2099-01-01')
  assert.ok(!urls[1].includes('date='))
  assert.equal(await getRate(fetcher, 'JPY', 'ZZZ', null), null)
  assert.equal((await getRate(fetcher, 'MYR', 'MYR', null))?.rate, 1)
})

test('checklist: add, tick, edit, reorder, delete, template without duplicates', () => {
  const db = testDb()
  const t = trip(db)
  const a = createChecklistItem(db, t.id, { title: '护照', category: 'documents', assignee: '我' })
  const b = createChecklistItem(db, t.id, { title: '充电宝', category: 'electronics' })
  assert.deepEqual(listChecklist(db, t.id).map((x) => x.title), ['护照', '充电宝'])
  assert.equal(updateChecklistItem(db, t.id, a.id, { done: true }).done, true)
  moveChecklistItem(db, t.id, b.id, -1)
  assert.deepEqual(listChecklist(db, t.id).map((x) => x.title), ['充电宝', '护照'])
  const first = addChecklistTemplate(db, t.id, 'zh')
  assert.ok(first.added > 10)
  assert.equal(addChecklistTemplate(db, t.id, 'zh').added, 0)
  deleteChecklistItem(db, t.id, b.id)
  assert.ok(!listChecklist(db, t.id).some((x) => x.id === b.id))
})
