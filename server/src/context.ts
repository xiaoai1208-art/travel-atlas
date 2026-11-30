import type { DB } from './db/index.js'
import type { Env } from './env.js'
import type { ProviderFetcher } from './providers/fetcher.js'
import type { LandmarkJob } from './services/landmarkJob.js'

/** Shared dependencies passed to every route module (easy to swap in tests). */
export type AppContext = {
  db: DB
  env: Env
  fetcher: ProviderFetcher
  landmarkJob: LandmarkJob
}
