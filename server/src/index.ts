import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { openDatabase, schemaVersion } from './db/index.js'
import { env } from './env.js'
import { ProviderFetcher } from './providers/fetcher.js'
import { LandmarkJob } from './services/landmarkJob.js'
import type { AppContext } from './context.js'
import { snapshot } from './services/backup.js'
import { snapshotDir } from './routes/backup.js'
import { providerKey, providers } from './providers/registry.js'
import type { ProviderId } from './providers/registry.js'
import { pruneSessions, userCount } from './services/auth.js'

const db = openDatabase(env.DATABASE_PATH)
const fetcher = new ProviderFetcher(db, env)
fetcher.pruneCache()
pruneSessions(db)
setInterval(() => pruneSessions(db), 6 * 3600_000).unref()

const ctx = { db, env, fetcher } as AppContext
ctx.landmarkJob = new LandmarkJob(ctx)
const app = createApp(ctx)

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`[server] Travel Atlas API on http://localhost:${info.port}  (schema v${schemaVersion(db)}, db ${env.DATABASE_PATH})`)
  const missing = (Object.keys(providers) as ProviderId[]).filter((id) => providers[id].keyEnv && !providerKey(env, id))
  if (missing.length) console.log(`[server] keys not configured yet: ${missing.map((id) => providers[id].name).join(', ')} — see server/.env.example`)
  if (userCount(db) === 0) console.log('[auth] no accounts yet — the first account you create becomes the administrator and keeps the existing trips')
  if (!env.WIKIMEDIA_CONTACT) console.log('[server] WIKIMEDIA_CONTACT is not set — Wikimedia may rate-limit requests more strictly')
  // Automatic daily database snapshot (keeps the last 7) — in addition to JSON backups.
  const autoSnapshot = () =>
    snapshot(db, snapshotDir(ctx), 'auto', 7).then(
      (s) => console.log(`[backup] snapshot ${s.name}`),
      (e) => console.warn('[backup] snapshot failed:', e instanceof Error ? e.message : e),
    )
  void autoSnapshot()
  setInterval(autoSnapshot, 24 * 3600_000).unref()
  const queued = ctx.landmarkJob.enqueueStaleCountries()
  if (queued) console.log(`[landmarks] building landmark profiles for ${queued} countries in the background`)
})

function shutdown() {
  db.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
