import { randomUUID } from 'node:crypto'
import type { DB } from '../db/index.js'
import { AppError } from '../lib/errors.js'
import type { FxRate } from '../services/fx.js'
import { getTrip, getTripDetail } from './trips.js'
import type { Activity } from './trips.js'

/**
 * Expenses of a trip. Amounts are stored in the currency they were paid in (integer hundredths);
 * when that differs from the trip currency, the Frankfurter rate used (and its date) is stored with
 * the expense so totals can be shown in the trip currency and the rate date is always visible.
 */

export const EXPENSE_CATEGORIES = ['flights', 'accommodation', 'food', 'transport', 'attractions', 'shopping', 'other'] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

export type Expense = {
  id: string
  tripId: string
  title: string
  category: ExpenseCategory
  payer: string
  spentOn: string | null
  planned: number | null
  actual: number | null
  currency: string
  fx: { rate: number; date: string; provider: string; target: string } | null
  shared: boolean
  notes: string
  createdAt: string
  updatedAt: string
}

export type ExpenseInput = {
  title: string
  category: ExpenseCategory
  payer?: string
  spentOn?: string | null
  planned?: number | null
  actual?: number | null
  currency: string
  shared?: boolean
  notes?: string
}

type Row = {
  id: string
  trip_id: string
  title: string
  category: ExpenseCategory
  payer: string
  spent_on: string | null
  planned_minor: number | null
  actual_minor: number | null
  currency: string
  fx_rate: number | null
  fx_date: string | null
  fx_provider: string | null
  fx_target: string | null
  shared: number
  notes: string
  created_at: string
  updated_at: string
}

const toMinor = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 100))
const fromMinor = (v: number | null) => (v === null ? null : v / 100)

function fromRow(r: Row): Expense {
  return {
    id: r.id,
    tripId: r.trip_id,
    title: r.title,
    category: r.category,
    payer: r.payer,
    spentOn: r.spent_on,
    planned: fromMinor(r.planned_minor),
    actual: fromMinor(r.actual_minor),
    currency: r.currency,
    fx: r.fx_rate !== null && r.fx_date && r.fx_target ? { rate: r.fx_rate, date: r.fx_date, provider: r.fx_provider ?? 'frankfurter', target: r.fx_target } : null,
    shared: r.shared === 1,
    notes: r.notes,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

export function listExpenses(db: DB, tripId: string): Expense[] {
  getTrip(db, tripId)
  const rows = db.prepare("SELECT * FROM expenses WHERE trip_id = ? ORDER BY COALESCE(spent_on, '9999-12-31'), created_at").all(tripId) as Row[]
  return rows.map((r) => fromRow({ ...r }))
}

export function getExpense(db: DB, tripId: string, id: string): Expense {
  const r = db.prepare('SELECT * FROM expenses WHERE id = ? AND trip_id = ?').get(id, tripId) as Row | undefined
  if (!r) throw new AppError(404, 'expense_not_found', 'Expense not found')
  return fromRow({ ...r })
}

function check(input: Partial<ExpenseInput>) {
  if (input.planned === null && input.actual === null) throw new AppError(400, 'amount_required', 'Enter a planned or an actual amount.')
}

export function createExpense(db: DB, tripId: string, input: ExpenseInput, fx: FxRate | null): Expense {
  const trip = getTrip(db, tripId)
  if ((input.planned ?? null) === null && (input.actual ?? null) === null) throw new AppError(400, 'amount_required', 'Enter a planned or an actual amount.')
  const id = randomUUID()
  const t = new Date().toISOString()
  db.prepare(
    `INSERT INTO expenses (id, trip_id, title, category, payer, spent_on, planned_minor, actual_minor, currency, fx_rate, fx_date, fx_provider, fx_target, shared, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    tripId,
    input.title.trim(),
    input.category,
    (input.payer ?? '').trim(),
    input.spentOn ?? null,
    toMinor(input.planned),
    toMinor(input.actual),
    input.currency,
    fx?.rate ?? null,
    fx?.date ?? null,
    fx ? fx.provider : null,
    fx ? trip.currency : null,
    input.shared ? 1 : 0,
    input.notes ?? '',
    t,
    t,
  )
  return getExpense(db, tripId, id)
}

/** `fx` is the new rate when the currency, date or trip currency changed; `undefined` keeps the stored one. */
export function updateExpense(db: DB, tripId: string, id: string, patch: Partial<ExpenseInput>, fx?: FxRate | null): Expense {
  const cur = getExpense(db, tripId, id)
  const trip = getTrip(db, tripId)
  const next = { ...cur, ...patch }
  check({ planned: next.planned, actual: next.actual })
  const keepFx = fx === undefined
  db.prepare(
    `UPDATE expenses SET title = ?, category = ?, payer = ?, spent_on = ?, planned_minor = ?, actual_minor = ?, currency = ?,
       fx_rate = ?, fx_date = ?, fx_provider = ?, fx_target = ?, shared = ?, notes = ?, updated_at = ? WHERE id = ? AND trip_id = ?`,
  ).run(
    next.title.trim(),
    next.category,
    (next.payer ?? '').trim(),
    next.spentOn ?? null,
    toMinor(next.planned),
    toMinor(next.actual),
    next.currency,
    keepFx ? (cur.fx?.rate ?? null) : (fx?.rate ?? null),
    keepFx ? (cur.fx?.date ?? null) : (fx?.date ?? null),
    keepFx ? (cur.fx?.provider ?? null) : fx ? fx.provider : null,
    keepFx ? (cur.fx?.target ?? null) : fx ? trip.currency : null,
    next.shared ? 1 : 0,
    next.notes ?? '',
    new Date().toISOString(),
    id,
    tripId,
  )
  return getExpense(db, tripId, id)
}

export function deleteExpense(db: DB, tripId: string, id: string) {
  getExpense(db, tripId, id)
  db.prepare('DELETE FROM expenses WHERE id = ? AND trip_id = ?').run(id, tripId)
}

// ---------- summary ----------

export type ConvertedExpense = Expense & {
  /** Amounts in the trip currency; null when no usable rate is stored. */
  plannedInTrip: number | null
  actualInTrip: number | null
  converted: 'same' | 'rate' | 'missing'
  /** A cost entered on an itinerary activity (hotel, flight, ticket): planned, edited in the itinerary. */
  fromItinerary?: boolean
}

/** Who pays whom how much so the shared costs come out even. */
export type Settlement = {
  /** Each person's share of the shared costs. */
  share: number
  people: Array<{ name: string; paid: number; balance: number }>
  transfers: Array<{ from: string; to: string; amount: number }>
  /** Travellers with no name in the expenses (they paid nothing that was recorded). */
  unnamed: number
}

export type BudgetSummary = {
  tripId: string
  currency: string
  budget: number | null
  travellers: number
  days: number
  plannedTotal: number
  actualTotal: number
  /** Trip budget minus actual spending (null without a budget). */
  remaining: number | null
  /** Planned amounts of items not paid yet + actual amounts — the expected final cost. */
  forecastTotal: number
  perPerson: number
  perDay: number
  byCategory: Array<{ category: ExpenseCategory; planned: number; actual: number }>
  byDay: Array<{ date: string | null; actual: number; planned: number }>
  byPayer: Array<{ payer: string; paid: number }>
  sharedTotal: number
  /** null when nothing shared was paid, or the payers have no names. */
  settlement: Settlement | null
  /** Expenses that could not be converted into the trip currency (left out of the totals). */
  unconverted: number
  /** Expenses converted into an earlier trip currency — need re-converting. */
  stale: number
  expenses: ConvertedExpense[]
}

const r2 = (x: number) => Math.round(x * 100) / 100

export function budgetSummary(db: DB, tripId: string): BudgetSummary {
  const trip = getTrip(db, tripId)
  const list = listExpenses(db, tripId)
  const days = Math.round((Date.parse(trip.endDate) - Date.parse(trip.startDate)) / 86_400_000) + 1
  const expenses: ConvertedExpense[] = list.map((e) => {
    if (e.currency === trip.currency) return { ...e, plannedInTrip: e.planned, actualInTrip: e.actual, converted: 'same' }
    if (e.fx && e.fx.target === trip.currency)
      return { ...e, plannedInTrip: e.planned === null ? null : r2(e.planned * e.fx.rate), actualInTrip: e.actual === null ? null : r2(e.actual * e.fx.rate), converted: 'rate' }
    return { ...e, plannedInTrip: null, actualInTrip: null, converted: 'missing' }
  })
  expenses.push(...itineraryCosts(db, tripId, trip.currency, list))
  const usable = expenses.filter((e) => e.converted !== 'missing')
  const sum = (f: (e: ConvertedExpense) => number | null) => r2(usable.reduce((s, e) => s + (f(e) ?? 0), 0))
  const plannedTotal = sum((e) => e.plannedInTrip)
  const actualTotal = sum((e) => e.actualInTrip)
  // A deposit is not the whole bill: an item paid only in part still counts at its planned amount.
  const forecastTotal = sum((e) => (e.actualInTrip !== null && e.plannedInTrip !== null ? Math.max(e.actualInTrip, e.plannedInTrip) : (e.actualInTrip ?? e.plannedInTrip)))
  const byCategory = EXPENSE_CATEGORIES.map((category) => {
    const cs = usable.filter((e) => e.category === category)
    return { category, planned: r2(cs.reduce((s, e) => s + (e.plannedInTrip ?? 0), 0)), actual: r2(cs.reduce((s, e) => s + (e.actualInTrip ?? 0), 0)) }
  }).filter((c) => c.planned > 0 || c.actual > 0)
  const dayMap = new Map<string | null, { actual: number; planned: number }>()
  for (const e of usable) {
    const d = dayMap.get(e.spentOn) ?? { actual: 0, planned: 0 }
    d.actual += e.actualInTrip ?? 0
    d.planned += e.plannedInTrip ?? 0
    dayMap.set(e.spentOn, d)
  }
  const byDay = [...dayMap.entries()]
    .map(([date, v]) => ({ date, actual: r2(v.actual), planned: r2(v.planned) }))
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))
  const payerMap = new Map<string, number>()
  for (const e of usable) if (e.actualInTrip) payerMap.set(e.payer || '', (payerMap.get(e.payer || '') ?? 0) + e.actualInTrip)
  return {
    tripId,
    currency: trip.currency,
    budget: trip.budget,
    travellers: trip.travellers,
    days,
    plannedTotal,
    actualTotal,
    remaining: trip.budget === null ? null : r2(trip.budget - actualTotal),
    forecastTotal,
    perPerson: r2(actualTotal / trip.travellers),
    perDay: r2(actualTotal / Math.max(1, days)),
    byCategory,
    byDay,
    byPayer: [...payerMap.entries()].map(([payer, paid]) => ({ payer, paid: r2(paid) })).sort((a, b) => b.paid - a.paid),
    sharedTotal: sum((e) => (e.shared ? (e.actualInTrip ?? 0) : 0)),
    settlement: settle(usable, trip.travellers),
    unconverted: expenses.filter((e) => e.converted === 'missing').length,
    stale: expenses.filter((e) => e.currency !== trip.currency && e.fx && e.fx.target !== trip.currency).length,
    expenses,
  }
}

/** What kind of cost an itinerary activity is. */
function categoryOf(a: Activity): ExpenseCategory {
  if (a.title.startsWith('住宿：') || a.title.startsWith('Stay:')) return 'accommodation'
  if (a.transportMode === 'flight') return 'flights'
  if (!a.latlng && a.transportMode) return 'transport'
  if (/^(午餐|晚餐|早餐|Lunch|Dinner|Breakfast)/.test(a.title)) return 'food'
  return 'attractions'
}

/**
 * Costs typed on itinerary activities (a hotel's price, a flight) count as planned spending, so the
 * budget is not missing them. Skipped when an expense with the same title already records it.
 * Another currency is converted with the newest rate already stored for it, else left unconverted.
 */
function itineraryCosts(db: DB, tripId: string, currency: string, recorded: Expense[]): ConvertedExpense[] {
  const titles = new Set(recorded.map((e) => e.title.trim().toLowerCase()))
  const rateFor = (cur: string) =>
    [...recorded].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).find((e) => e.currency === cur && e.fx?.target === currency)?.fx ?? null
  const out: ConvertedExpense[] = []
  for (const d of getTripDetail(db, tripId).days) {
    for (const a of d.activities) {
      if (a.cost === null || a.cost <= 0) continue
      const names = [a.title, a.placeName ?? ''].map((x) => x.trim().toLowerCase()).filter(Boolean)
      if (names.some((n) => titles.has(n) || [...titles].some((t) => t.includes(n) || n.includes(t)))) continue
      const cur = a.costCurrency ?? currency
      const fx = cur === currency ? null : rateFor(cur)
      const plannedInTrip = cur === currency ? a.cost : fx ? r2(a.cost * fx.rate) : null
      out.push({
        id: `activity:${a.id}`,
        tripId,
        title: a.title,
        category: categoryOf(a),
        payer: '',
        spentOn: d.date,
        planned: a.cost,
        actual: null,
        currency: cur,
        fx,
        shared: true,
        notes: '',
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
        plannedInTrip,
        actualInTrip: null,
        converted: cur === currency ? 'same' : fx ? 'rate' : 'missing',
        fromItinerary: true,
      })
    }
  }
  return out
}

/**
 * Settling up the shared costs that were paid: each of the travellers owes an equal share; who paid
 * more gets it back from who paid less, in as few transfers as possible. Travellers who never appear
 * as a payer are counted (they owe their share) but cannot be named.
 */
export function settle(expenses: Array<Pick<ConvertedExpense, 'payer' | 'shared' | 'actualInTrip'>>, travellers: number): Settlement | null {
  const paid = new Map<string, number>()
  for (const e of expenses) if (e.shared && e.actualInTrip && e.payer.trim()) paid.set(e.payer.trim(), (paid.get(e.payer.trim()) ?? 0) + e.actualInTrip)
  if (paid.size === 0) return null
  const total = [...paid.values()].reduce((a, b) => a + b, 0)
  const n = Math.max(travellers, paid.size)
  const share = total / n
  const people = [...paid.entries()].map(([name, p]) => ({ name, paid: r2(p), balance: r2(p - share) }))
  const unnamed = n - paid.size
  const owe = [...people.filter((p) => p.balance < 0).map((p) => ({ name: p.name, left: -p.balance })), ...Array.from({ length: unnamed }, (_, i) => ({ name: `#${i + 1}`, left: share }))]
  const get = people.filter((p) => p.balance > 0).map((p) => ({ name: p.name, left: p.balance }))
  const transfers: Settlement['transfers'] = []
  owe.sort((a, b) => b.left - a.left)
  get.sort((a, b) => b.left - a.left)
  for (const o of owe) {
    for (const g of get) {
      if (o.left < 0.005) break
      if (g.left < 0.005) continue
      const amount = Math.min(o.left, g.left)
      transfers.push({ from: o.name, to: g.name, amount: r2(amount) })
      o.left -= amount
      g.left -= amount
    }
  }
  return { share: r2(share), people: people.sort((a, b) => b.balance - a.balance), transfers: transfers.filter((t) => t.amount >= 0.01), unnamed }
}
