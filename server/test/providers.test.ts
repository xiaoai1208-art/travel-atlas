import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { migrations } from '../src/db/migrations.ts'
import { ProviderFetcher } from '../src/providers/fetcher.ts'
import { TokenBucket } from '../src/providers/rateLimiter.ts'
import { ProviderError } from '../src/lib/errors.ts'
import type { Env } from '../src/env.ts'

// node:sqlite stands in for better-sqlite3 here: same prepare/get/run API, no native build needed.
function freshDb() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  for (const m of migrations) db.exec(m.sql)
  return db as unknown as ConstructorParameters<typeof ProviderFetcher>[0]
}

const baseEnv: Env = { PORT: 8787, DATABASE_PATH: ':memory:', UPLOAD_DIR: './x', OPENTRIPMAP_API_KEY: undefined, GEOAPIFY_API_KEY: undefined, ORS_API_KEY: undefined, WIKIMEDIA_CONTACT: 'me@example.com' }

function mockFetch(responses: Array<{ status: number; body?: unknown }>) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    const r = responses.shift()
    if (!r) throw new Error('no more mock responses')
    return new Response(r.body === undefined ? '' : JSON.stringify(r.body), { status: r.status })
  }) as typeof fetch
  return { impl, calls }
}

test('schema: migrations apply and constraints hold', () => {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  for (const m of migrations) db.exec(m.sql)
  const now = new Date().toISOString()
  db.prepare(`INSERT INTO trips (id,name,destination_name,start_date,end_date,created_at,updated_at) VALUES ('t1','Tokyo','Tokyo','2026-11-19','2026-11-29',?,?)`).run(now, now)
  assert.throws(() => db.prepare(`INSERT INTO trips (id,name,destination_name,start_date,end_date,created_at,updated_at) VALUES ('t2','x','x','2026-11-29','2026-11-19',?,?)`).run(now, now), /CHECK/)
  assert.throws(() => db.prepare(`INSERT INTO expenses (id,trip_id,title,category,currency,created_at,updated_at) VALUES ('e1','t1','x','bogus','MYR',?,?)`).run(now, now), /CHECK/)
  assert.throws(() => db.prepare(`INSERT INTO trip_days (id,trip_id,day_index,date) VALUES ('d1','missing',0,'2026-11-19')`).run(), /FOREIGN KEY/)
  // cascade delete
  db.prepare(`INSERT INTO trip_days (id,trip_id,day_index,date) VALUES ('d1','t1',0,'2026-11-19')`).run()
  db.prepare(`INSERT INTO activities (id,trip_day_id,position,title,created_at,updated_at) VALUES ('a1','d1',0,'Senso-ji',?,?)`).run(now, now)
  db.prepare(`DELETE FROM trips WHERE id='t1'`).run()
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM activities').get() as { n: number }).n, 0)
})

test('token bucket spaces requests', async () => {
  const b = new TokenBucket(10, 1)
  const start = Date.now()
  await Promise.all([b.take(), b.take(), b.take()])
  const elapsed = Date.now() - start
  assert.ok(elapsed >= 180, `expected >= 180ms, got ${elapsed}`)
})

test('missing key → missing_key error, no network call', async () => {
  const { impl, calls } = mockFetch([])
  const f = new ProviderFetcher(freshDb(), baseEnv, impl)
  await assert.rejects(f.fetchJson('geoapify', { url: 'https://api.geoapify.com/v2/places?x=1' }), (e: unknown) => e instanceof ProviderError && e.code === 'provider_missing_key')
  assert.equal(calls.length, 0)
})

test('key is added to URL, response cached without the key', async () => {
  const { impl, calls } = mockFetch([{ status: 200, body: { ok: 1 } }])
  const db = freshDb()
  const f = new ProviderFetcher(db, { ...baseEnv, GEOAPIFY_API_KEY: 'SECRET' }, impl)
  const r1 = await f.fetchJson<{ ok: number }>('geoapify', { url: 'https://api.geoapify.com/v2/places?x=1' })
  assert.equal(r1.cached, false)
  assert.match(calls[0].url, /apikey=SECRET/)
  assert.equal((calls[0].init?.headers as Record<string, string>)['User-Agent'].includes('me@example.com'), true)
  const r2 = await f.fetchJson<{ ok: number }>('geoapify', { url: 'https://api.geoapify.com/v2/places?x=1' })
  assert.equal(r2.cached, true)
  assert.deepEqual(r2.data, { ok: 1 })
  assert.equal(calls.length, 1)
  const keys = (db.prepare('SELECT cache_key FROM api_cache').all() as Array<{ cache_key: string }>).map((r) => r.cache_key)
  assert.ok(keys.every((k) => !k.includes('SECRET')), 'API key must not be stored in cache keys')
  assert.equal(f.usageToday('geoapify').calls, 1)
})

test('retries a 500 then succeeds; usage counts both calls', async () => {
  const { impl, calls } = mockFetch([{ status: 500 }, { status: 200, body: { v: 2 } }])
  const f = new ProviderFetcher(freshDb(), baseEnv, impl)
  const r = await f.fetchJson<{ v: number }>('openmeteo', { url: 'https://api.open-meteo.com/v1/forecast?latitude=1&longitude=2' })
  assert.equal(r.data.v, 2)
  assert.equal(calls.length, 2)
  assert.deepEqual(f.usageToday('openmeteo'), { calls: 2, errors: 1 })
})

test('404 is not retried', async () => {
  const { impl, calls } = mockFetch([{ status: 404 }])
  const f = new ProviderFetcher(freshDb(), baseEnv, impl)
  await assert.rejects(f.fetchJson('frankfurter', { url: 'https://api.frankfurter.dev/v2/rate/XXX/YYY' }), (e: unknown) => e instanceof ProviderError && e.code === 'provider_upstream_error')
  assert.equal(calls.length, 1)
})

test('quota reached → serves stale cache, else quota error', async () => {
  const db = freshDb()
  const day = new Date().toISOString().slice(0, 10)
  db.prepare('INSERT INTO api_usage (provider, day, calls) VALUES (?, ?, ?)').run('frankfurter', day, 999_999)
  db.prepare('INSERT INTO api_cache (cache_key, provider, status, body, fetched_at, expires_at) VALUES (?,?,?,?,?,?)').run(
    'frankfurter|GET|https://api.frankfurter.dev/v2/rates|', 'frankfurter', 200, '{"old":true}', '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z')
  const { impl, calls } = mockFetch([])
  const f = new ProviderFetcher(db, baseEnv, impl)
  const r = await f.fetchJson<{ old: boolean }>('frankfurter', { url: 'https://api.frankfurter.dev/v2/rates' })
  assert.equal(r.stale, true)
  assert.equal(r.data.old, true)
  await assert.rejects(f.fetchJson('frankfurter', { url: 'https://api.frankfurter.dev/v2/other' }), (e: unknown) => e instanceof ProviderError && e.code === 'provider_quota_exceeded')
  assert.equal(calls.length, 0)
})

test('identical concurrent requests share one upstream call', async () => {
  const { impl, calls } = mockFetch([{ status: 200, body: { n: 1 } }])
  const f = new ProviderFetcher(freshDb(), baseEnv, impl)
  const [a, b] = await Promise.all([
    f.fetchJson<{ n: number }>('openmeteo', { url: 'https://api.open-meteo.com/v1/forecast?x=1' }),
    f.fetchJson<{ n: number }>('openmeteo', { url: 'https://api.open-meteo.com/v1/forecast?x=1' }),
  ])
  assert.equal(a.data.n, 1)
  assert.equal(b.data.n, 1)
  assert.equal(calls.length, 1)
})
