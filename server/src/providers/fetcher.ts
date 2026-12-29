import type { DB } from '../db/index.js'
import type { Env } from '../env.js'
import { ProviderError } from '../lib/errors.js'
import { TokenBucket } from './rateLimiter.js'
import { providerKey, providers, userAgent } from './registry.js'
import type { ProviderId } from './registry.js'

export type ProviderResult<T> = {
  data: T
  provider: ProviderId
  fetchedAt: string
  /** true when served from our cache without a network call */
  cached: boolean
  /** true when the cache entry had expired but was served because the provider was unavailable */
  stale: boolean
}

export type ProviderRequest = {
  /** Full URL **without** any API key — the key is added here so it never lands in the cache key. */
  url: string
  /** How the key is attached, for providers that need one. */
  auth?: { type: 'query'; param: string } | { type: 'header'; name: string; prefix?: string }
  method?: 'GET' | 'POST'
  body?: unknown
  ttlSeconds?: number
  headers?: Record<string, string>
  timeoutMs?: number
  /** Never read or write the cache (AI conversations). */
  noCache?: boolean
  /** Retries after the first attempt (default 2). */
  retries?: number
}

const MAX_RETRIES = 2
const TIMEOUT_MS = 15_000

function utcDay(d = new Date()) {
  return d.toISOString().slice(0, 10)
}

/**
 * The day a provider's daily quota counts in. Most reset at 00:00 UTC; Google's free Gemini quota resets at
 * midnight Pacific time, so its count is kept per Pacific day (marked "PT" so it never mixes with a UTC day).
 */
export function quotaDay(id: ProviderId, d = new Date()) {
  const tz = providers[id].resetTimeZone
  if (!tz) return utcDay(d)
  return `${new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)} PT`
}

/**
 * The single path through which the server talks to third-party data providers.
 * Handles: missing keys, caching, rate limiting, daily quota protection,
 * retries with backoff, stale-cache fallback and usage accounting.
 */
export class ProviderFetcher {
  private readonly buckets = new Map<ProviderId, TokenBucket>()
  /** Identical requests already in flight share one upstream call. */
  private readonly inflight = new Map<string, Promise<ProviderResult<unknown>>>()
  private readonly db: DB
  private readonly env: Env
  private readonly fetchImpl: typeof fetch

  constructor(db: DB, env: Env, fetchImpl: typeof fetch = fetch) {
    this.db = db
    this.env = env
    this.fetchImpl = fetchImpl
  }

  private bucket(id: ProviderId) {
    let b = this.buckets.get(id)
    if (!b) {
      b = new TokenBucket(providers[id].ratePerSecond)
      this.buckets.set(id, b)
    }
    return b
  }

  usageToday(id: ProviderId): { calls: number; errors: number } {
    const row = this.db.prepare('SELECT calls, errors FROM api_usage WHERE provider = ? AND day = ?').get(id, quotaDay(id)) as
      | { calls: number; errors: number }
      | undefined
    return { calls: row?.calls ?? 0, errors: row?.errors ?? 0 }
  }

  /**
   * One binary download (e.g. a static map image) with the same key handling, rate limit and
   * daily-quota accounting as JSON calls. Not cached here — callers keep their own file cache.
   */
  async fetchBinary(id: ProviderId, req: { url: string; auth?: { type: 'query'; param: string }; timeoutMs?: number }): Promise<{ bytes: Buffer; contentType: string }> {
    const cfg = providers[id]
    let url = req.url
    if (cfg.keyEnv) {
      const apiKey = providerKey(this.env, id)
      if (!apiKey) throw new ProviderError(id, 'missing_key', `${cfg.name} API key is not configured (${String(cfg.keyEnv)} in server/.env).`)
      url += `${url.includes('?') ? '&' : '?'}${req.auth?.param ?? 'apikey'}=${encodeURIComponent(apiKey)}`
    }
    if (this.usageToday(id).calls >= cfg.dailyLimit) throw new ProviderError(id, 'quota_exceeded', `Daily limit reached for ${cfg.name}.`)
    await this.bucket(id).take()
    let res: Response
    try {
      res = await this.fetchImpl(url, { headers: { 'User-Agent': userAgent(this.env) }, signal: AbortSignal.timeout(req.timeoutMs ?? 20_000) })
    } catch (e) {
      this.recordCall(id, true)
      const timeout = e instanceof Error && e.name === 'TimeoutError'
      throw new ProviderError(id, timeout ? 'timeout' : 'network', `${cfg.name} ${timeout ? 'timed out' : 'could not be reached'}.`)
    }
    this.recordCall(id, !res.ok)
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)
      throw new ProviderError(id, res.status === 429 ? 'rate_limited' : 'upstream_error', `${cfg.name} responded with HTTP ${res.status}. ${detail}`)
    }
    return { bytes: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') ?? 'application/octet-stream' }
  }

  private recordCall(id: ProviderId, failed: boolean) {
    this.db
      .prepare(
        `INSERT INTO api_usage (provider, day, calls, errors) VALUES (?, ?, 1, ?)
         ON CONFLICT (provider, day) DO UPDATE SET calls = calls + 1, errors = errors + excluded.errors`,
      )
      .run(id, quotaDay(id), failed ? 1 : 0)
  }

  private cacheKey(id: ProviderId, req: ProviderRequest) {
    return `${id}|${req.method ?? 'GET'}|${req.url}|${req.body === undefined ? '' : JSON.stringify(req.body)}`
  }

  private readCache(key: string) {
    return this.db.prepare('SELECT body, fetched_at, expires_at FROM api_cache WHERE cache_key = ?').get(key) as
      | { body: string; fetched_at: string; expires_at: string }
      | undefined
  }

  fetchJson<T>(id: ProviderId, req: ProviderRequest): Promise<ProviderResult<T>> {
    const key = this.cacheKey(id, req)
    const existing = this.inflight.get(key)
    if (existing) return existing as Promise<ProviderResult<T>>
    const p = this.doFetch<T>(id, req, key).finally(() => this.inflight.delete(key))
    this.inflight.set(key, p)
    return p
  }

  private async doFetch<T>(id: ProviderId, req: ProviderRequest, key: string): Promise<ProviderResult<T>> {
    const cfg = providers[id]
    const cached = req.noCache ? undefined : this.readCache(key)
    const now = new Date()

    if (cached && cached.expires_at > now.toISOString()) {
      return { data: JSON.parse(cached.body) as T, provider: id, fetchedAt: cached.fetched_at, cached: true, stale: false }
    }

    const serveStale = (err: ProviderError): ProviderResult<T> => {
      if (cached) return { data: JSON.parse(cached.body) as T, provider: id, fetchedAt: cached.fetched_at, cached: true, stale: true }
      throw err
    }

    // Missing key
    let url = req.url
    const headers: Record<string, string> = { 'User-Agent': userAgent(this.env), Accept: 'application/json', ...req.headers }
    if (cfg.keyEnv) {
      const apiKey = providerKey(this.env, id)
      if (!apiKey) return serveStale(new ProviderError(id, 'missing_key', `${cfg.name} API key is not configured (${String(cfg.keyEnv)} in server/.env).`))
      if (req.auth?.type === 'header') headers[req.auth.name] = (req.auth.prefix ?? '') + apiKey
      else url += `${url.includes('?') ? '&' : '?'}${req.auth?.param ?? 'apikey'}=${encodeURIComponent(apiKey)}`
    }

    // Daily quota protection
    if (this.usageToday(id).calls >= cfg.dailyLimit) {
      return serveStale(new ProviderError(id, 'quota_exceeded', `Daily limit reached for ${cfg.name} (${cfg.dailyLimit} calls). It resets at 00:00 ${cfg.resetTimeZone ? 'Pacific time' : 'UTC'}.`))
    }

    let lastError: ProviderError | undefined
    const maxRetries = req.retries ?? MAX_RETRIES
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      await this.bucket(id).take()
      let res: Response
      try {
        res = await this.fetchImpl(url, {
          method: req.method ?? 'GET',
          headers: req.body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
          body: req.body === undefined ? undefined : JSON.stringify(req.body),
          signal: AbortSignal.timeout(req.timeoutMs ?? cfg.timeoutMs ?? TIMEOUT_MS),
        })
      } catch (e) {
        this.recordCall(id, true)
        const timeout = e instanceof Error && e.name === 'TimeoutError'
        lastError = new ProviderError(id, timeout ? 'timeout' : 'network', `${cfg.name} ${timeout ? 'timed out' : 'could not be reached'}.`)
        await backoff(attempt, undefined, maxRetries)
        continue
      }

      if (res.ok) {
        this.recordCall(id, false)
        const text = await res.text()
        let data: T
        try {
          data = JSON.parse(text) as T
        } catch {
          return serveStale(new ProviderError(id, 'upstream_error', `${cfg.name} returned a response that is not JSON.`))
        }
        const fetchedAt = new Date().toISOString()
        const ttl = req.ttlSeconds ?? cfg.defaultTtlSeconds
        if (req.noCache || ttl <= 0) return { data, provider: id, fetchedAt, cached: false, stale: false }
        this.db
          .prepare(
            `INSERT INTO api_cache (cache_key, provider, status, body, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (cache_key) DO UPDATE SET status = excluded.status, body = excluded.body, fetched_at = excluded.fetched_at, expires_at = excluded.expires_at`,
          )
          .run(key, id, res.status, text, fetchedAt, new Date(Date.now() + ttl * 1000).toISOString())
        return { data, provider: id, fetchedAt, cached: false, stale: false }
      }

      this.recordCall(id, true)
      const retryable = res.status === 429 || res.status >= 500
      // Keep a short piece of the provider's own explanation (never contains our key).
      const detail = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)
      lastError = new ProviderError(
        id,
        res.status === 429 ? 'rate_limited' : 'upstream_error',
        `${cfg.name} responded with HTTP ${res.status}.${detail ? ` ${detail}` : ''}`,
      )
      if (!retryable) break
      const retryAfter = Number(res.headers.get('retry-after'))
      await backoff(attempt, Number.isFinite(retryAfter) && retryAfter > 0 && retryAfter <= 20 ? retryAfter * 1000 : undefined, maxRetries)
    }

    return serveStale(lastError ?? new ProviderError(id, 'upstream_error', `${cfg.name} request failed.`))
  }

  /** Remove expired cache rows older than a grace period (expired rows are kept a while as stale fallback). */
  pruneCache(graceDays = 30) {
    const cutoff = new Date(Date.now() - graceDays * 86_400_000).toISOString()
    return this.db.prepare('DELETE FROM api_cache WHERE expires_at < ?').run(cutoff).changes
  }
}

function backoff(attempt: number, overrideMs?: number, maxRetries = MAX_RETRIES) {
  if (attempt >= maxRetries) return Promise.resolve()
  const ms = overrideMs ?? 500 * 3 ** attempt
  return new Promise((r) => setTimeout(r, ms))
}
