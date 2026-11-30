import { Hono } from 'hono'
import type { AppContext } from '../context.js'
import { schemaVersion } from '../db/index.js'
import { providerKey, providers } from '../providers/registry.js'
import type { ProviderId } from '../providers/registry.js'

export function systemRoutes(ctx: AppContext) {
  const r = new Hono()

  r.get('/health', (c) => c.json({ ok: true, schemaVersion: schemaVersion(ctx.db), time: new Date().toISOString() }))

  /** Which providers are configured and how much of today's quota each has used. */
  r.get('/providers', (c) =>
    c.json({
      day: new Date().toISOString().slice(0, 10),
      providers: (Object.keys(providers) as ProviderId[]).map((id) => {
        const p = providers[id]
        const usage = ctx.fetcher.usageToday(id)
        return {
          id,
          name: p.name,
          homepage: p.homepage,
          attribution: p.attribution,
          requiresKey: Boolean(p.keyEnv),
          configured: !p.keyEnv || Boolean(providerKey(ctx.env, id)),
          officialQuota: p.officialQuota,
          dailyLimit: p.dailyLimit,
          callsToday: usage.calls,
          errorsToday: usage.errors,
        }
      }),
    }),
  )

  return r
}
