import { Hono } from 'hono'
import type { Context } from 'hono'
import { z } from 'zod'
import type { AppContext } from '../context.js'
import { AppError } from '../lib/errors.js'
import { applyPlan, createPlan, deletePlan, editPlan, getPlan, listPlans, MAX_PLAN_CITIES, MAX_PLAN_DAYS, regenerateDay, requirePlanOwner } from '../planner/service.js'
import { userOf } from '../lib/session.js'
import { CATEGORIES } from '../planner/types.js'
import { lookupPlace, searchCities } from '../services/geocode.js'
import { itemNames } from '../services/wikimedia.js'
import { placeNameIn } from '../services/placeName.js'
import type { CityResult } from '../services/geocode.js'
import { placeFacts, placePlaces, placeSummary, resolveWikidataPlace } from '../services/placeInfo.js'
import { placesNear, POI_KINDS } from '../services/geoapify.js'
import { findPhotos } from '../services/photoFill.js'
import type { PoiKind } from '../services/geoapify.js'
import { aiPicks } from '../services/aiPicks.js'
import { routeBetween, ROUTE_MODES } from '../services/routing.js'
import { staticMap } from '../services/staticMap.js'
import { mapTile } from '../services/tiles.js'
import path from 'node:path'
import { ProviderError } from '../lib/errors.js'
import { aiTarget } from '../assistant/llm.js'
import { providerKey, providers } from '../providers/registry.js'
import { isoDate } from '../lib/validators.js'
import { getCountry } from '../data/countries.js'
import { seriousAdvisories } from '../services/advisory.js'

const date = isoDate
const latlng = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])

const destination = z.object({
  name: z.string().trim().min(1).max(160),
  displayName: z.string().max(400),
  countryCode: z.string().length(2).toUpperCase().nullable(),
  latlng,
  radiusKm: z.number().min(1).max(50),
  osmUrl: z.string().url().nullable(),
  wikidataId: z.string().regex(/^Q\d+$/).nullable(),
})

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
  avoid: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length).optional(),
  popularity: z.enum(['famous', 'balanced', 'offbeat']).optional(),
  segments: z.array(z.object({ destination, startDate: date, endDate: date })).max(MAX_PLAN_CITIES).optional(),
  // Arrival / departure: local "HH:MM" when known; otherwise the first and last days are half days unless "full".
  arriveAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  leaveAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  edgeDays: z.enum(['half', 'full']).optional(),
  origin: z.string().trim().max(80).nullable().optional(),
  avoidPlaces: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  via: z.enum(['assistant', 'form']).optional(),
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

export { destination as destinationSchema, planInput as planInputSchema }

export function geoRoutes(ctx: AppContext) {
  const r = new Hono()
  /** City search (Nominatim). Called on submit only — never per keystroke. */
  r.get('/cities', async (c) => {
    const q = (c.req.query('q') ?? '').trim()
    if (q.length < 2) throw new AppError(400, 'query_too_short', 'Type at least 2 characters')
    const lang = c.req.query('lang') === 'en' ? 'en' : 'zh'
    const results = await searchCities(ctx.fetcher, q, lang, { broad: c.req.query('scope') === 'all' })
    return c.json({ results, source: { name: 'Nominatim / OpenStreetMap', url: 'https://www.openstreetmap.org/copyright', licence: 'ODbL' } })
  })

  /** Official travel advisories at level 3–4 for these countries (?countries=AF,TH). Empty when the source is down. */
  r.get('/advisories', async (c) => {
    const codes = (c.req.query('countries') ?? '').split(',').map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z]{2}$/.test(x)).slice(0, 10)
    if (!codes.length) return c.json({ advisories: [] })
    try {
      return c.json({ advisories: await seriousAdvisories(ctx.fetcher, codes), source: { name: 'U.S. Department of State', url: 'https://travel.state.gov/' } })
    } catch {
      return c.json({ advisories: [], unavailable: true })
    }
  })

  const findPlace = async (osmType: string, osmId: string, lang: 'zh' | 'en') => {
    const place =
      osmType === 'wikidata' ? await resolveWikidataPlace(ctx.fetcher, /^\d+$/.test(osmId) ? `Q${osmId}` : osmId.toUpperCase(), lang) : await lookupPlace(ctx.fetcher, osmType, Number(osmId), lang)
    if (!place) throw new AppError(404, 'place_not_found', 'This place was not found in OpenStreetMap.')
    return place
  }

  /** A city or region page: the place itself, Wikidata facts + photo, and the Wikipedia introduction. */
  r.get('/place/:osmType/:osmId', async (c) => {
    const lang = c.req.query('lang') === 'en' ? 'en' : 'zh'
    const place = await findPlace(c.req.param('osmType'), c.req.param('osmId'), lang)
    let facts = null
    let factsError = false
    if (place.wikidataId) {
      try {
        facts = await placeFacts(ctx.fetcher, place.wikidataId)
      } catch {
        factsError = true
      }
    }
    let summary = null
    try {
      summary = await placeSummary(ctx.fetcher, facts, place.name, lang)
    } catch {
      summary = null
    }
    // No photo of its own on Wikidata: a real Commons photo of the place, or one taken in its centre.
    let photo = null
    if (!facts?.image) {
      const [p] = await findPhotos(
        ctx.fetcher,
        [{ qid: place.wikidataId, names: [place.name], coords: place.latlng, nearbyRadius: Math.min(3000, Math.max(300, (place.radiusKm ?? 2) * 300)) }],
        960,
      )
      photo = p
    }
    return c.json({ place, facts, factsError, summary, photo })
  })

  /** Best-known real places around it (Wikidata). Slow the first time for a city — the page loads it separately. */
  r.get('/place/:osmType/:osmId/places', async (c) => {
    const lang = c.req.query('lang') === 'en' ? 'en' : 'zh'
    const place = await findPlace(c.req.param('osmType'), c.req.param('osmId'), lang)
    ctx.landmarkJob.yieldFor(60_000)
    try {
      return c.json(await placePlaces(ctx.fetcher, place))
    } finally {
      ctx.landmarkJob.resume()
    }
  })
  const geoapifySource = { name: 'Geoapify', url: 'https://www.geoapify.com/', attribution: providers.geoapify.attribution, licence: 'ODbL (OpenStreetMap)' }
  const kindOf = (v: string | undefined): PoiKind => (POI_KINDS as readonly string[]).includes(v ?? '') ? (v as PoiKind) : 'food'

  const poisFor = async (place: CityResult, kind: PoiKind, lang: 'zh' | 'en') => {
    if (!providerKey(ctx.env, 'geoapify')) return { configured: false, kind, items: [], source: geoapifySource }
    const items = await placesNear(ctx.fetcher, place.latlng, place.radiusKm, kind, lang)
    return { configured: true, kind, items, source: geoapifySource }
  }

  const wikidataPlaces = async (place: CityResult) => {
    ctx.landmarkJob.yieldFor(60_000)
    try {
      return await placePlaces(ctx.fetcher, place)
    } finally {
      ctx.landmarkJob.resume()
    }
  }

  const aiFor = async (place: CityResult, kind: PoiKind, lang: 'zh' | 'en') => {
    const target = aiTarget(ctx.env)
    if (!target) throw new AppError(503, 'assistant_not_configured', 'The AI needs GEMINI_API_KEY (free) in server/.env.')
    const hasGeo = Boolean(providerKey(ctx.env, 'geoapify'))
    if (kind === 'stay' && !hasGeo) throw new AppError(503, 'geoapify_not_configured', 'Accommodation needs GEOAPIFY_API_KEY in server/.env.')
    const pois = hasGeo ? await placesNear(ctx.fetcher, place.latlng, place.radiusKm, kind, lang) : []
    let candidates: Awaited<ReturnType<typeof placePlaces>>['attractions'] = []
    if (kind === 'sights' || (kind === 'food' && !hasGeo)) {
      const wd = await wikidataPlaces(place)
      candidates = kind === 'sights' ? wd.attractions : wd.food
    }
    const country = place.countryCode ? (getCountry(place.countryCode)?.name.en ?? place.countryCode) : null
    const result = await aiPicks(ctx.fetcher, ctx.env, { city: place.name, country, kind, lang, pois, candidates })
    return { kind, ...result, model: target.model, provider: target.label, generatedAt: new Date().toISOString() }
  }

  /** Real restaurants, cafés, stays and sights around the place (Geoapify / OpenStreetMap). */
  r.get('/place/:osmType/:osmId/pois', async (c) => {
    const lang = c.req.query('lang') === 'en' ? 'en' : 'zh'
    const place = await findPlace(c.req.param('osmType'), c.req.param('osmId'), lang)
    return c.json(await poisFor(place, kindOf(c.req.query('kind')), lang))
  })

  const aiBody = z.object({ kind: z.enum(POI_KINDS), lang: z.enum(['zh', 'en']).default('zh') })
  /** AI picks from the real lists above (never invents places) — explained, and labelled as AI-written in the UI. */
  r.post('/place/:osmType/:osmId/ai', async (c) => {
    const { kind, lang } = await parse(c, aiBody)
    const place = await findPlace(c.req.param('osmType'), c.req.param('osmId'), lang)
    return c.json(await aiFor(place, kind, lang))
  })

  // The same, for any point (a trip's destination): /area/...?lat=&lng=&r=&name=&cc=
  const areaQuery = z.object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
    r: z.coerce.number().min(1).max(15).default(5),
    name: z.string().trim().max(120).default(''),
    cc: z.string().regex(/^[A-Za-z]{2}$/).optional(),
  })
  const areaOf = (query: Record<string, string>): CityResult => {
    const q = areaQuery.safeParse(query)
    if (!q.success) throw new AppError(400, 'invalid_query', 'lat and lng must be valid coordinates')
    const { lat, lng, r: radiusKm, name, cc } = q.data
    return {
      name: name || `${lat.toFixed(3)}, ${lng.toFixed(3)}`,
      displayName: name,
      countryCode: cc?.toUpperCase() ?? null,
      latlng: [lat, lng],
      radiusKm,
      osmType: 'area',
      osmId: 0,
      osmUrl: `https://www.openstreetmap.org/#map=14/${lat}/${lng}`,
      wikidataId: null,
      placeType: 'city',
    }
  }
  r.get('/area/pois', async (c) => {
    const lang = c.req.query('lang') === 'en' ? 'en' : 'zh'
    return c.json(await poisFor(areaOf(c.req.query()), kindOf(c.req.query('kind')), lang))
  })
  r.get('/area/places', async (c) => c.json(await wikidataPlaces(areaOf(c.req.query()))))
  r.post('/area/ai', async (c) => {
    const { kind, lang } = await parse(c, aiBody)
    return c.json(await aiFor(areaOf(c.req.query()), kind, lang))
  })

  const point = z.string().regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/)
  const routeQuery = z.object({ from: point, to: point, mode: z.enum(ROUTE_MODES), at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional() })
  /** Real route time and distance between two stops (Geoapify Routing). */
  r.get('/route', async (c) => {
    const q = routeQuery.safeParse(c.req.query())
    if (!q.success) throw new AppError(400, 'invalid_query', 'from, to (lat,lng) and mode are required')
    const parsePt = (v: string) => v.split(',').map(Number) as [number, number]
    if (!providerKey(ctx.env, 'geoapify')) return c.json({ configured: false })
    try {
      return c.json({ configured: true, route: await routeBetween(ctx.fetcher, parsePt(q.data.from), parsePt(q.data.to), q.data.mode, { transitousContact: ctx.env.TRANSITOUS_CONTACT, at: q.data.at }) })
    } catch (e) {
      // "No route" (e.g. no transit lines mapped) comes back as a 4xx from the service.
      if (e instanceof ProviderError && e.code === 'provider_upstream_error' && /HTTP 4\d\d/.test(e.message)) return c.json({ configured: true, route: { mode: q.data.mode, unavailable: true, reason: e.message.slice(0, 200) } })
      throw e
    }
  })

  /**
   * A static map image for the travel handbook: /staticmap?pts=lat,lng;lat,lng&labels=1;2&w=&h=
   * The Geoapify key stays on the server; images are cached on disk next to the database.
   */
  const mapQuery = z.object({
    pts: z.string().regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?(;-?\d+(\.\d+)?,-?\d+(\.\d+)?){0,29}$/),
    labels: z.string().max(200).default(''),
    w: z.coerce.number().int().min(200).max(1200).default(800),
    h: z.coerce.number().int().min(150).max(1200).default(420),
  })
  r.get('/staticmap', async (c) => {
    const q = mapQuery.safeParse(c.req.query())
    if (!q.success) throw new AppError(400, 'invalid_query', 'pts must be up to 30 "lat,lng" pairs separated by ";"')
    const labels = q.data.labels.split(';')
    const stops = q.data.pts.split(';').map((p, i) => ({ latlng: p.split(',').map(Number) as [number, number], label: labels[i] || String(i + 1) }))
    const dir = path.join(path.dirname(path.resolve(ctx.env.DATABASE_PATH)), 'cache', 'maps')
    const img = await staticMap(ctx.fetcher, dir, stops, { w: q.data.w, h: q.data.h })
    return new Response(new Uint8Array(img.bytes), { headers: { 'Content-Type': img.contentType, 'Cache-Control': 'private, max-age=2592000' } })
  })

  /** Map tiles for the interactive maps: /tiles/{z}/{x}/{y}.png (append @2x for sharp screens). */
  r.get('/tiles/:z/:x/:tile', async (c) => {
    const z = Number(c.req.param('z'))
    const x = Number(c.req.param('x'))
    const m = /^(\d+)(@2x)?\.png$/.exec(c.req.param('tile'))
    if (!m || !Number.isInteger(z) || z < 0 || z > 20 || !Number.isInteger(x) || x < 0 || x >= 2 ** z || Number(m[1]) >= 2 ** z) {
      throw new AppError(400, 'invalid_tile', 'Invalid tile address')
    }
    if (!providerKey(ctx.env, 'geoapify_tiles')) throw new AppError(503, 'geoapify_not_configured', 'Maps need GEOAPIFY_API_KEY in server/.env.')
    const dir = path.join(path.dirname(path.resolve(ctx.env.DATABASE_PATH)), 'cache', 'tiles')
    const bytes = await mapTile(ctx.fetcher, dir, z, x, Number(m[1]), !!m[2])
    return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=2592000' } })
  })

  /**
   * Names of Wikidata items in the reader's language, so saved activities follow the language switch:
   * /names?ids=Q1,Q2&lang=en. Chinese only in Simplified script; null when the item has no such name.
   */
  r.get('/names', async (c) => {
    const lang = c.req.query('lang') === 'en' ? 'en' : 'zh'
    const ids = (c.req.query('ids') ?? '').split(',').filter((q) => /^Q\d+$/.test(q)).slice(0, 200)
    const names = await itemNames(ctx.fetcher, ids)
    const out: Record<string, string | null> = {}
    for (const id of ids) {
      const n = names.get(id)
      out[id] = (lang === 'zh' ? n?.zh : n?.en) ?? null
    }
    return c.json({ names: out })
  })

  /** One city / region name in the other language ("雷克雅未克" ↔ "Reykjavík"), via the map search. */
  r.get('/place-name', async (c) => {
    const lang = c.req.query('lang') === 'en' ? 'en' : 'zh'
    const q = (c.req.query('q') ?? '').trim().slice(0, 80)
    // One country, or several for a trip across borders ("JP,KR").
    const country = /^[A-Za-z]{2}(,[A-Za-z]{2}){0,11}$/.test(c.req.query('country') ?? '') ? c.req.query('country')! : null
    if (!q) return c.json({ name: null })
    return c.json({ name: await placeNameIn(ctx.fetcher, q, lang, country) })
  })

  return r
}

export function plannerRoutes(ctx: AppContext) {
  const r = new Hono()

  // Plans are personal: someone else's plan is "not found".
  r.use('/plans/:id/*', async (c, next) => {
    requirePlanOwner(ctx.db, c.req.param('id')!, userOf(c).id)
    await next()
  })
  r.use('/plans/:id', async (c, next) => {
    requirePlanOwner(ctx.db, c.req.param('id')!, userOf(c).id)
    await next()
  })

  r.get('/plans', (c) => c.json({ plans: listPlans(ctx.db, userOf(c).id) }))

  r.post('/plans', async (c) => {
    const input = await parse(c, planInput)
    ctx.landmarkJob.yieldFor(120_000)
    try {
      return c.json(await createPlan(ctx.db, ctx.fetcher, input, { userId: userOf(c).id }), 201)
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
    const { visitsByDay } = await parse(c, z.object({ visitsByDay: z.array(z.array(z.string().regex(/^Q\d+$/)).max(20)).max(MAX_PLAN_DAYS) }))
    return c.json(await editPlan(ctx.db, ctx.fetcher, c.req.param('id'), visitsByDay))
  })

  r.post('/plans/:id/apply', async (c) => {
    const body = await parse(c, z.object({ lang: z.enum(['zh', 'en']), name: z.string().max(120).optional() }))
    return c.json(applyPlan(ctx.db, c.req.param('id'), { ...body, userId: userOf(c).id }), 201)
  })


  return r
}
