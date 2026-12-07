import { Hono } from 'hono'
import { z } from 'zod'
import type { AppContext } from '../context.js'
import { countries, getCountry } from '../data/countries.js'
import { countryLandmarks } from '../data/landmarkMap.js'
import { AppError } from '../lib/errors.js'
import { getProfile, listProfiles } from '../services/landmarks.js'
import { requireAdmin } from '../lib/session.js'

export function landmarkRoutes(ctx: AppContext) {
  const r = new Hono()

  r.get('/status', (c) => {
    const profiles = listProfiles(ctx.db, 'country')
    const count = (s: string) => profiles.filter((p) => p.status === s).length
    return c.json({
      countries: { total: countries.length, built: profiles.length, curated: count('curated'), auto: count('auto'), none: count('none') },
      cities: { built: listProfiles(ctx.db, 'city').length },
      job: ctx.landmarkJob.status(),
    })
  })

  /** Full country → landmark mapping, for review and backup. */
  r.get('/export', (c) => {
    requireAdmin(c)
    return c.json(
      countries.map((country) => {
        const p = getProfile(ctx.db, 'country', country.code)
        return {
          code: country.code,
          nameEn: country.name.en,
          nameZh: country.name.zh,
          status: p?.status ?? 'pending',
          method: p?.method ?? null,
          primaryLandmark: p?.primary ?? null,
          secondaryLandmarks: p?.secondary ?? [],
          heroImage: p?.image
            ? {
                file: p.image.file,
                url: p.image.largeUrl,
                fullUrl: p.image.fullUrl,
                srcset: p.image.srcset,
                width: p.image.width,
                height: p.image.height,
                sourcePage: p.image.sourceUrl,
                author: p.image.author,
                licence: p.image.licence,
                licenceUrl: p.image.licenceUrl,
              }
            : null,
          curatedMapping: countryLandmarks[country.code] ?? null,
          note: p?.note ?? '',
          updatedAt: p?.updatedAt ?? null,
        }
      }),
    )
  })

  r.get('/country/:code', (c) => {
    const country = getCountry(c.req.param('code'))
    if (!country) throw new AppError(404, 'country_not_found', 'Unknown country code')
    return c.json({ profile: getProfile(ctx.db, 'country', country.code) })
  })

  const rebuildBody = z.object({ scope: z.enum(['missing', 'all', 'country']), code: z.string().length(2).optional() })
  r.post('/rebuild', async (c) => {
    requireAdmin(c)
    const body = rebuildBody.safeParse(await c.req.json().catch(() => ({})))
    if (!body.success) throw new AppError(400, 'invalid_body', 'scope must be "missing", "all" or "country" (with code)')
    const { scope, code } = body.data
    if (scope === 'country') {
      const country = code ? getCountry(code) : undefined
      if (!country) throw new AppError(400, 'invalid_code', 'A valid two-letter country code is required')
      const n = ctx.landmarkJob.enqueue([{ type: 'country', code: country.code }], true)
      return c.json({ queued: n })
    }
    return c.json({ queued: ctx.landmarkJob.enqueueStaleCountries(scope === 'all') })
  })

  return r
}
