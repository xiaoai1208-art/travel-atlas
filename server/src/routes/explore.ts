import { Hono } from 'hono'
import { z } from 'zod'
import type { AppContext } from '../context.js'
import { COUNTRY_DATA_SOURCE, countries, getCountry } from '../data/countries.js'
import { AppError } from '../lib/errors.js'
import { getCountryMedia, getPopularCities } from '../services/countryMedia.js'
import { getWeather, timeZoneAt } from '../services/weather.js'
import { countryEssentials, monthlyClimate } from '../services/essentials.js'
import { countryAttractions, countryDishes } from '../services/countryPlaces.js'
import { wikipediaSummary } from '../services/wikimedia.js'
import { getProfile, listProfiles, withCurrentNames } from '../services/landmarks.js'

function requireCountry(code: string) {
  const c = getCountry(code)
  if (!c) throw new AppError(404, 'country_not_found', `Unknown country code: ${code}`)
  return c
}

const PENDING = Symbol('pending')
/** How long a page waits for weather / climate before it is told "still looking, ask again". */
const ANSWER_WITHIN_MS = 6_000

/** The value of `p` if it settles within `ms`, else PENDING — `p` keeps running (and fills the cache). */
async function within<T>(p: Promise<T>, ms: number): Promise<T | typeof PENDING> {
  p.catch(() => undefined) // a late failure must not become an unhandled rejection
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<typeof PENDING>((resolve) => (timer = setTimeout(() => resolve(PENDING), ms)))
  try {
    return await Promise.race([p, late])
  } finally {
    clearTimeout(timer)
  }
}

export function exploreRoutes(ctx: AppContext) {
  const r = new Hono()

  /** All countries — bundled data, instant. */
  r.get('/countries', (c) => c.json({ source: COUNTRY_DATA_SOURCE, countries }))

  /** Banner images + capitals for all countries (Wikidata + Commons). Slow only on the first call. */
  r.get('/countries/media', async (c) => {
    const media = await getCountryMedia(ctx.fetcher)
    const landmarks = Object.fromEntries((await withCurrentNames(ctx.fetcher, listProfiles(ctx.db, 'country'))).map((p) => [p.subjectKey, p]))
    return c.json({ media: Object.fromEntries(media), landmarks, job: ctx.landmarkJob.status() })
  })

  r.get('/countries/:code', async (c) => {
    const country = requireCountry(c.req.param('code'))
    let media = null
    let mediaError: string | null = null
    try {
      media = (await getCountryMedia(ctx.fetcher)).get(country.code) ?? null
    } catch (e) {
      mediaError = e instanceof Error ? e.message : 'Wikidata unavailable'
    }
    const stored = getProfile(ctx.db, 'country', country.code)
    const landmark = stored ? (await withCurrentNames(ctx.fetcher, [stored], { secondary: true }))[0]! : null
    if (!landmark && media) ctx.landmarkJob.enqueue([{ type: 'country', code: country.code }], true)
    return c.json({ source: COUNTRY_DATA_SOURCE, country, media, mediaError, landmark })
  })

  /** Wikipedia introduction, Chinese first (falls back to English and says so). */
  r.get('/countries/:code/summary', async (c) => {
    const country = requireCountry(c.req.param('code'))
    const lang = c.req.query('lang') === 'en' ? 'en' : 'zh'
    let titles: { en: string | null; zh: string | null } = { en: country.name.en, zh: null }
    try {
      titles = (await getCountryMedia(ctx.fetcher)).get(country.code)?.wiki ?? titles
    } catch {
      /* Wikidata down: fall back to the English common name as the article title */
    }
    let summary = null
    if (lang === 'zh' && titles.zh) summary = await wikipediaSummary(ctx.fetcher, 'zh', titles.zh)
    if (!summary && titles.en) summary = await wikipediaSummary(ctx.fetcher, 'en', titles.en)
    return c.json({ requestedLang: lang, summary })
  })

  r.get('/countries/:code/cities', async (c) => {
    const country = requireCountry(c.req.param('code'))
    const result = await getPopularCities(ctx.fetcher, country.code)
    const missing: Array<{ type: 'city'; qid: string; latlng: [number, number]; population: number }> = []
    const profiles = await withCurrentNames(
      ctx.fetcher,
      result.cities.map((city) => getProfile(ctx.db, 'city', city.wikidataId)).filter((p): p is NonNullable<typeof p> => !!p),
    )
    const cities = result.cities.map((city) => {
      const profile = profiles.find((p) => p.subjectKey === city.wikidataId) ?? null
      const retry = profile?.method === 'error' && Date.now() - Date.parse(profile.updatedAt) > 3_600_000
      // Built before profiles fell back to an area photo (2026-12-07): build again so the card gets a photo.
      const noPhoto = !!profile && !profile.image && profile.updatedAt < '2026-12-07T04:47:00.000Z'
      // Portrait photos built before landmarks preferred card-shaped photos: look again for a landscape one.
      const portrait = !!profile?.image && (profile.image.width ?? 1) < (profile.image.height ?? 0) && profile.updatedAt < '2026-12-07T08:25:00.000Z'
      if (!profile || retry || noPhoto || portrait) missing.push({ type: 'city', qid: city.wikidataId, latlng: city.latlng, population: city.population })
      return { ...city, landmark: profile && profile.image ? { primary: profile.primary, image: profile.image, status: profile.status } : null }
    })
    if (missing.length) ctx.landmarkJob.enqueue(missing)
    return c.json({ ...result, cities, landmarksPending: missing.length, source: { name: 'Wikidata', url: 'https://www.wikidata.org/', licence: 'CC0' } })
  })

  /** Best-known attractions across the country and its signature dishes (Wikidata). Slow the first time — loaded separately. */
  r.get('/countries/:code/places', async (c) => {
    const country = requireCountry(c.req.param('code'))
    const media = (await getCountryMedia(ctx.fetcher)).get(country.code)
    if (!media) throw new AppError(503, 'wikidata_unavailable', 'Wikidata has no item for this country right now.')
    const centre: [number, number] = media.capital?.latlng ?? country.latlng
    ctx.landmarkJob.yieldFor(90_000)
    try {
      const attractions = await countryAttractions(ctx.fetcher, media.wikidataId, centre)
      let dishes: Awaited<ReturnType<typeof countryDishes>> = []
      let dishesError = false
      try {
        dishes = await countryDishes(ctx.fetcher, media.wikidataId)
      } catch {
        dishesError = true
      }
      return c.json({ attractions, dishes, dishesError, source: { name: 'Wikidata', url: 'https://www.wikidata.org/', licence: 'CC0' } })
    } finally {
      ctx.landmarkJob.resume()
    }
  })

  const weatherQuery = z.object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
    days: z.coerce.number().int().min(1).max(16).optional(),
  })

  /** Emergency numbers, plugs, voltage, driving side and calling code (Wikidata). */
  r.get('/countries/:code/essentials', async (c) => {
    const country = requireCountry(c.req.param('code'))
    const qid = (await getCountryMedia(ctx.fetcher)).get(country.code)?.wikidataId
    if (!qid) throw new AppError(404, 'not_found', 'No Wikidata item for this country')
    return c.json(await countryEssentials(ctx.fetcher, qid))
  })

  /**
   * Typical weather per month from three years of observations; null when unavailable. The first lookup
   * for a place can be slow: after a few seconds the answer is `{ pending: true }` while the lookup
   * finishes in the background (and is cached), and the page asks again.
   */
  r.get('/climate', async (c) => {
    const parsed = weatherQuery.safeParse(c.req.query())
    if (!parsed.success) throw new AppError(400, 'invalid_query', 'lat and lng must be valid coordinates')
    const res = await within(monthlyClimate(ctx.fetcher, parsed.data.lat, parsed.data.lng), ANSWER_WITHIN_MS)
    return c.json(res === PENDING ? { climate: null, pending: true } : { climate: res })
  })

  r.get('/weather', async (c) => {
    const parsed = weatherQuery.safeParse(c.req.query())
    if (!parsed.success) throw new AppError(400, 'invalid_query', 'lat and lng must be valid coordinates')
    const res = await within(getWeather(ctx.fetcher, parsed.data.lat, parsed.data.lng, parsed.data.days), ANSWER_WITHIN_MS)
    return res === PENDING ? c.json({ pending: true }, 202) : c.json(res)
  })

  /** The place's time zone, for the local clock (no need to wait for the climate). */
  r.get('/timezone', async (c) => {
    const parsed = weatherQuery.safeParse(c.req.query())
    if (!parsed.success) throw new AppError(400, 'invalid_query', 'lat and lng must be valid coordinates')
    return c.json({ timeZone: await timeZoneAt(ctx.fetcher, parsed.data.lat, parsed.data.lng) })
  })

  return r
}
