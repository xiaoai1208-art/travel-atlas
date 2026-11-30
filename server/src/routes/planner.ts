import { Hono } from 'hono'
import type { Context } from 'hono'
import { z } from 'zod'
import type { AppContext } from '../context.js'
import { AppError } from '../lib/errors.js'
import { applyPlan, createPlan, deletePlan, editPlan, getPlan, listPlans, regenerateDay } from '../planner/service.js'
import { CATEGORIES } from '../planner/types.js'
import { searchCities } from '../services/geocode.js'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
const latlng = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])

const planInput = z.object({
  destination: z.object({
    name: z.string().trim().min(1).max(160),
    displayName: z.string().max(400),
    countryCode: z.string().length(2).toUpperCase().nullable(),
    latlng,
    radiusKm: z.number().min(1).max(50),
    osmUrl: z.string().url().nullable(),
    wikidataId: z.string().regex(/^Q\d+$/).nullable(),
  }),
  startDate: date,
  endDate: date,
  travellers: z.number().int().min(1).max(100),
  budget: z.number().min(0).max(1e10).nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  preferences: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length),
  keywords: z.array(z.string().trim().min(1).max(40)).max(10),
  pace: z.enum(['relaxed', 'moderate', 'intensive']),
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

export function geoRoutes(ctx: AppContext) {
  const r = new Hono()
  /** City search (Nominatim). Called on submit only — never per keystroke. */
  r.get('/cities', async (c) => {
    const q = (c.req.query('q') ?? '').trim()
    if (q.length < 2) throw new AppError(400, 'query_too_short', 'Type at least 2 characters')
    const lang = c.req.query('lang') === 'en' ? 'en' : 'zh'
    const results = await searchCities(ctx.fetcher, q, lang)
    return c.json({ results, source: { name: 'Nominatim / OpenStreetMap', url: 'https://www.openstreetmap.org/copyright', licence: 'ODbL' } })
  })
  return r
}

export function plannerRoutes(ctx: AppContext) {
  const r = new Hono()

  r.get('/plans', (c) => c.json({ plans: listPlans(ctx.db) }))

  r.post('/plans', async (c) => {
    const input = await parse(c, planInput)
    ctx.landmarkJob.yieldFor(120_000)
    try {
      return c.json(await createPlan(ctx.db, ctx.fetcher, input), 201)
    } finally {
      ctx.landmarkJob.resume()
    }
  })

  r.get('/plans/:id', (c) => c.json(getPlan(ctx.db, c.req.param('id'))))

  r.delete('/plans/:id', (c) => {
    deletePlan(ctx.db, c.req.param('id'))
    return c.body(null, 204)
  })

  r.post('/plans/:id/days/:index/regenerate', async (c) => {
    const { variant } = await parse(c, z.object({ variant: z.number().int().min(0).max(1000) }))
    ctx.landmarkJob.yieldFor(30_000)
    return c.json(await regenerateDay(ctx.db, ctx.fetcher, c.req.param('id'), Number(c.req.param('index')), variant))
  })

  r.put('/plans/:id/days', async (c) => {
    const { visitsByDay } = await parse(c, z.object({ visitsByDay: z.array(z.array(z.string().regex(/^Q\d+$/)).max(20)).max(31) }))
    return c.json(await editPlan(ctx.db, ctx.fetcher, c.req.param('id'), visitsByDay))
  })

  r.post('/plans/:id/apply', async (c) => {
    const body = await parse(c, z.object({ lang: z.enum(['zh', 'en']), name: z.string().max(120).optional() }))
    return c.json(applyPlan(ctx.db, c.req.param('id'), body), 201)
  })

  return r
}
