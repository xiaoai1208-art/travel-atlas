import { Hono } from 'hono'
import type { Context } from 'hono'
import { z } from 'zod'
import type { AppContext } from '../context.js'
import { AppError } from '../lib/errors.js'
import { clockTime, isoDate } from '../lib/validators.js'
import { userOf } from '../lib/session.js'
import { tripChecks } from '../planner/service.js'
import { dayDirections } from '../services/dayDirections.js'
import { tripLocalNames } from '../services/localNames.js'
import {
  createActivity,
  createTrip,
  deleteActivity,
  deleteTrip,
  getTripDetail,
  listTrips,
  moveActivity,
  updateActivity,
  updateDayNotes,
  updateTrip,
  sortDayByTime,
} from '../repos/trips.js'

const date = isoDate
const currency = z.string().regex(/^[A-Z]{3}$/, 'Use a 3-letter ISO currency code')
const latlng = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]).nullable()
const money = z.number().min(0).max(1e10).nullable()
const provenance = z.enum(['verified', 'estimated', 'user', 'unavailable'])

const tripInput = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  destinationName: z.string().trim().min(1, 'Destination is required').max(160),
  countryCode: z.string().length(2).toUpperCase().nullable().optional(),
  countryCodes: z.array(z.string().length(2).toUpperCase()).max(12).optional(),
  cityName: z.string().trim().max(120).nullable().optional(),
  latlng: latlng.optional(),
  startDate: date,
  endDate: date,
  travellers: z.number().int().min(1).max(100),
  budget: money.optional(),
  currency,
  notes: z.string().max(200_000).optional(),
  status: z.enum(['planning', 'ongoing', 'completed']).optional(),
})

const activityInput = z.object({
  startTime: clockTime.nullable().optional(),
  title: z.string().trim().min(1, 'Title is required').max(200),
  placeId: z.string().nullable().optional(),
  placeName: z.string().trim().max(200).nullable().optional(),
  address: z.string().trim().max(400).nullable().optional(),
  description: z.string().max(10_000).optional(),
  imageUrl: z.string().url().nullable().optional(),
  imageAttribution: z.string().max(400).nullable().optional(),
  latlng: latlng.optional(),
  durationMin: z.number().int().min(1).max(24 * 60).nullable().optional(),
  durationProvenance: provenance.optional(),
  transportMode: z.enum(['walk', 'drive', 'bike', 'transit', 'taxi', 'flight', 'other']).nullable().optional(),
  cost: money.optional(),
  costCurrency: currency.nullable().optional(),
  costProvenance: provenance.optional(),
  notes: z.string().max(10_000).optional(),
  info: z.string().max(4_000).optional(),
  nights: z.number().int().min(1).max(60).nullable().optional(),
  sourceProvider: z.string().max(60).nullable().optional(),
  sourceUrl: z.string().url().nullable().optional(),
  externalId: z.string().max(200).nullable().optional(),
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

export function tripRoutes(ctx: AppContext) {
  const r = new Hono()
  const { db } = ctx

  // Access to /:id/… is checked for every request in app.ts (members only, role by method).
  r.get('/', (c) => c.json({ trips: listTrips(db, userOf(c).id) }))
  r.post('/', async (c) => c.json({ trip: createTrip(db, await parse(c, tripInput), userOf(c).id) }, 201))
  r.get('/:id', (c) => c.json({ trip: getTripDetail(db, c.req.param('id')) }))
  // The "before you go" check of the plan this trip was made from (empty for other trips).
  r.get('/:id/checks', (c) => {
    getTripDetail(db, c.req.param('id')) // 404 for unknown trips
    return c.json(tripChecks(db, c.req.param('id')))
  })
  // Each place's name and address as written locally (for showing a taxi driver), for the handbook.
  r.get('/:id/local-names', async (c) => c.json(await tripLocalNames(ctx.fetcher, getTripDetail(db, c.req.param('id')))))

  // How to get from each place of the day to the next (walk / public transport / taxi), for the handbook.
  r.get('/:id/days/:dayId/directions', async (c) => {
    const trip = getTripDetail(db, c.req.param('id'))
    if (!trip.days.some((d) => d.id === c.req.param('dayId'))) throw new AppError(404, 'day_not_found', 'Day not found')
    return c.json(await dayDirections(ctx.fetcher, trip, c.req.param('dayId'), ctx.env.TRANSITOUS_CONTACT))
  })
  r.patch('/:id', async (c) => c.json(updateTrip(db, c.req.param('id'), await parse(c, tripInput.partial()))))
  r.delete('/:id', (c) => {
    deleteTrip(db, c.req.param('id'))
    return c.body(null, 204)
  })

  r.patch('/:id/days/:dayId', async (c) => {
    const { notes } = await parse(c, z.object({ notes: z.string().max(20_000) }))
    updateDayNotes(db, c.req.param('id'), c.req.param('dayId'), notes)
    return c.body(null, 204)
  })

  r.post('/:id/days/:dayId/activities', async (c) =>
    c.json({ activity: createActivity(db, c.req.param('id'), c.req.param('dayId'), await parse(c, activityInput)) }, 201),
  )
  r.patch('/:id/activities/:activityId', async (c) =>
    c.json({ activity: updateActivity(db, c.req.param('id'), c.req.param('activityId'), await parse(c, activityInput.partial())) }),
  )
  // Put a day in time order (the day shows this when its times are out of order).
  r.post('/:id/days/:dayId/sort-by-time', (c) => {
    const trip = getTripDetail(db, c.req.param('id'))
    if (!trip.days.some((d) => d.id === c.req.param('dayId'))) throw new AppError(404, 'day_not_found', 'Day not found')
    sortDayByTime(db, c.req.param('dayId'))
    return c.json({ trip: getTripDetail(db, c.req.param('id')) })
  })
  r.post('/:id/activities/:activityId/move', async (c) => {
    const { dayId, index } = await parse(c, z.object({ dayId: z.string(), index: z.number().int().min(0) }))
    moveActivity(db, c.req.param('id'), c.req.param('activityId'), dayId, index)
    return c.json({ trip: getTripDetail(db, c.req.param('id')) })
  })
  r.delete('/:id/activities/:activityId', (c) => {
    deleteActivity(db, c.req.param('id'), c.req.param('activityId'))
    return c.body(null, 204)
  })

  return r
}
