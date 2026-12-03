import { Hono } from 'hono'
import type { Context } from 'hono'
import { z } from 'zod'
import type { AppContext } from '../context.js'
import { AppError } from '../lib/errors.js'
import {
  addChecklistTemplate,
  CHECKLIST_CATEGORIES,
  createChecklistItem,
  deleteChecklistItem,
  listChecklist,
  moveChecklistItem,
  updateChecklistItem,
} from '../repos/checklist.js'
import { budgetSummary, createExpense, deleteExpense, EXPENSE_CATEGORIES, getExpense, listExpenses, updateExpense } from '../repos/expenses.js'
import { getTrip } from '../repos/trips.js'
import { convert, getRate, listCurrencies } from '../services/fx.js'
import { isoDate } from '../lib/validators.js'
import type { FxRate } from '../services/fx.js'

const date = isoDate
const currency = z.string().regex(/^[A-Z]{3}$/, 'Use a 3-letter ISO currency code')
const amount = z.number().min(0).max(1e10).nullable()

const expenseInput = z.object({
  title: z.string().trim().min(1, 'Title is required').max(160),
  category: z.enum(EXPENSE_CATEGORIES),
  payer: z.string().max(80).optional(),
  spentOn: date.nullable().optional(),
  planned: amount.optional(),
  actual: amount.optional(),
  currency,
  shared: z.boolean().optional(),
  notes: z.string().max(5000).optional(),
})

const checklistInput = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  category: z.enum(CHECKLIST_CATEGORIES),
  assignee: z.string().max(80).optional(),
})

async function parse<T extends z.ZodTypeAny>(c: Context, schema: T): Promise<z.infer<T>> {
  const body = await c.req.json().catch(() => {
    throw new AppError(400, 'invalid_json', 'Request body must be JSON')
  })
  const r = schema.safeParse(body)
  if (!r.success) {
    const issue = r.error.issues[0]
    throw new AppError(400, 'validation_error', `${issue.path.join('.') || 'body'}: ${issue.message}`)
  }
  return r.data
}

/** Rate into the trip currency; a failed lookup is not fatal — the expense is kept and marked as not converted. */
async function rateFor(ctx: AppContext, tripCurrency: string, from: string, on: string | null | undefined): Promise<FxRate | null> {
  if (from === tripCurrency) return null
  try {
    return await getRate(ctx.fetcher, from, tripCurrency, on ?? null)
  } catch {
    return null
  }
}

export function fxRoutes(ctx: AppContext) {
  const r = new Hono()
  r.get('/currencies', async (c) => c.json({ currencies: await listCurrencies(ctx.fetcher), source: { name: 'Frankfurter', url: 'https://frankfurter.dev/' } }))
  r.get('/convert', async (c) => {
    const q = z
      .object({ amount: z.coerce.number().min(0).max(1e12), from: currency, to: currency, date: date.optional() })
      .safeParse({ amount: c.req.query('amount'), from: c.req.query('from')?.toUpperCase(), to: c.req.query('to')?.toUpperCase(), date: c.req.query('date') || undefined })
    if (!q.success) throw new AppError(400, 'validation_error', q.error.issues[0].message)
    return c.json(await convert(ctx.fetcher, q.data.amount, q.data.from, q.data.to, q.data.date))
  })
  return r
}

export function budgetRoutes(ctx: AppContext) {
  const r = new Hono()

  // ----- budget -----
  r.get('/:id/budget', (c) => c.json(budgetSummary(ctx.db, c.req.param('id'))))

  r.post('/:id/expenses', async (c) => {
    const id = c.req.param('id')
    const input = await parse(c, expenseInput)
    const trip = getTrip(ctx.db, id)
    const fx = await rateFor(ctx, trip.currency, input.currency, input.spentOn)
    return c.json(createExpense(ctx.db, id, input, fx), 201)
  })

  r.patch('/:id/expenses/:eid', async (c) => {
    const id = c.req.param('id')
    const patch = await parse(c, expenseInput.partial())
    const trip = getTrip(ctx.db, id)
    const cur = getExpense(ctx.db, id, c.req.param('eid'))
    const nextCurrency = patch.currency ?? cur.currency
    const nextDate = patch.spentOn !== undefined ? patch.spentOn : cur.spentOn
    // Look the rate up again only when something it depends on changed.
    const needs = nextCurrency !== trip.currency && (nextCurrency !== cur.currency || nextDate !== cur.spentOn || cur.fx?.target !== trip.currency)
    const fx = nextCurrency === trip.currency ? null : needs ? await rateFor(ctx, trip.currency, nextCurrency, nextDate) : undefined
    return c.json(updateExpense(ctx.db, id, cur.id, patch, fx))
  })

  r.delete('/:id/expenses/:eid', (c) => {
    deleteExpense(ctx.db, c.req.param('id'), c.req.param('eid'))
    return c.body(null, 204)
  })

  /** Look up rates again for expenses that are not converted into the current trip currency. */
  r.post('/:id/expenses/reconvert', async (c) => {
    const id = c.req.param('id')
    const trip = getTrip(ctx.db, id)
    let updated = 0
    let failed = 0
    for (const e of listExpenses(ctx.db, id)) {
      if (e.currency === trip.currency || e.fx?.target === trip.currency) continue
      const fx = await rateFor(ctx, trip.currency, e.currency, e.spentOn)
      updateExpense(ctx.db, id, e.id, {}, fx)
      if (fx) updated++
      else failed++
    }
    return c.json({ updated, failed, summary: budgetSummary(ctx.db, id) })
  })

  // ----- checklist -----
  r.get('/:id/checklist', (c) => c.json({ items: listChecklist(ctx.db, c.req.param('id')) }))

  r.post('/:id/checklist', async (c) => c.json(createChecklistItem(ctx.db, c.req.param('id'), await parse(c, checklistInput)), 201))

  r.post('/:id/checklist/template', async (c) => {
    const { lang, domestic } = await parse(c, z.object({ lang: z.enum(['zh', 'en']), domestic: z.boolean().optional() }))
    return c.json(addChecklistTemplate(ctx.db, c.req.param('id'), lang, { domestic }))
  })

  r.patch('/:id/checklist/:iid', async (c) => {
    const patch = await parse(c, checklistInput.partial().extend({ done: z.boolean().optional() }))
    return c.json(updateChecklistItem(ctx.db, c.req.param('id'), c.req.param('iid'), patch))
  })

  r.post('/:id/checklist/:iid/move', async (c) => {
    const { dir } = await parse(c, z.object({ dir: z.union([z.literal(-1), z.literal(1)]) }))
    return c.json({ items: moveChecklistItem(ctx.db, c.req.param('id'), c.req.param('iid'), dir) })
  })

  r.delete('/:id/checklist/:iid', (c) => {
    deleteChecklistItem(ctx.db, c.req.param('id'), c.req.param('iid'))
    return c.body(null, 204)
  })

  return r
}
