import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { testDb } from './helpers.ts'
import { createApp } from '../src/app.ts'
import type { AppContext } from '../src/context.ts'
import type { Env } from '../src/env.ts'

/** The whole HTTP layer: sessions, the sign-in wall, trip roles, invitations and admin-only tools. */

function makeApp(extra: Partial<Env> = {}) {
  const env = {
    PORT: 0,
    DATABASE_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ta-http-')), 'db.sqlite'),
    UPLOAD_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'ta-up-')),
    OLLAMA_URL: 'http://localhost:11434',
    ...extra,
  } as Env
  const ctx = { db: testDb(), env, fetcher: {}, landmarkJob: {} } as unknown as AppContext
  return createApp(ctx)
}

type App = ReturnType<typeof makeApp>

async function call(app: App, method: string, url: string, opts: { cookie?: string; body?: unknown; origin?: string } = {}) {
  const headers: Record<string, string> = {}
  if (opts.cookie) headers.cookie = opts.cookie
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  if (opts.origin) headers.origin = opts.origin
  const res = await app.request(url, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) })
  const text = await res.text()
  const setCookie = res.headers.get('set-cookie') ?? ''
  return { status: res.status, json: text ? JSON.parse(text) : null, setCookie, cookie: setCookie.match(/ta_session=[^;]+/)?.[0] }
}

const trip = { name: '冰岛', destinationName: '雷克雅未克', startDate: '2026-12-08', endDate: '2026-12-10', travellers: 2, currency: 'ISK' }

test('signed-out requests are refused, except the public ones', async () => {
  const app = makeApp()
  assert.equal((await call(app, 'GET', '/api/trips')).status, 401)
  assert.equal((await call(app, 'GET', '/api/trips')).json.error.code, 'unauthenticated')
  assert.equal((await call(app, 'GET', '/api/countries')).status, 401)
  assert.equal((await call(app, 'GET', '/uploads/x.jpg')).status, 401)
  assert.equal((await call(app, 'GET', '/api/system/health')).status, 200)
  const me = await call(app, 'GET', '/api/auth/me')
  assert.equal(me.status, 200)
  assert.equal(me.json.user, null)
  assert.equal(me.json.firstAccount, true)
})

test('sign up, sign in, sign out with an httpOnly session cookie', async () => {
  const app = makeApp()
  const up = await call(app, 'POST', '/api/auth/signup', { body: { email: 'Ann@x.io', name: 'Ann', password: 'password1' } })
  assert.equal(up.status, 201)
  assert.equal(up.json.user.isAdmin, true)
  assert.match(up.setCookie, /HttpOnly/i)
  assert.match(up.setCookie, /SameSite=Lax/i)
  assert.ok(up.cookie)
  assert.equal((await call(app, 'GET', '/api/auth/me', { cookie: up.cookie })).json.user.email, 'ann@x.io')
  assert.equal((await call(app, 'GET', '/api/trips', { cookie: up.cookie })).status, 200)

  assert.equal((await call(app, 'POST', '/api/auth/login', { body: { email: 'ann@x.io', password: 'nope-nope' } })).json.error.code, 'invalid_credentials')
  const login = await call(app, 'POST', '/api/auth/login', { body: { email: 'ANN@x.io', password: 'password1' } })
  assert.equal(login.status, 200)
  const out = await call(app, 'POST', '/api/auth/logout', { cookie: login.cookie })
  assert.equal(out.status, 204)
  assert.equal((await call(app, 'GET', '/api/trips', { cookie: login.cookie })).status, 401, 'session ended')
  assert.equal((await call(app, 'GET', '/api/trips', { cookie: up.cookie })).status, 200, 'other browser still signed in')
})

test('changes from another website are refused', async () => {
  const app = makeApp()
  const up = await call(app, 'POST', '/api/auth/signup', { body: { email: 'a@x.io', name: 'A', password: 'password1' } })
  const evil = await call(app, 'POST', '/api/trips', { cookie: up.cookie, body: trip, origin: 'https://evil.example' })
  assert.equal(evil.status, 403)
  assert.equal(evil.json.error.code, 'bad_origin')
  const ok = await call(app, 'POST', '/api/trips', { cookie: up.cookie, body: trip, origin: 'http://localhost' })
  assert.equal(ok.status, 201)
})

test('trips belong to the person who made them', async () => {
  const app = makeApp()
  const ann = (await call(app, 'POST', '/api/auth/signup', { body: { email: 'ann@x.io', name: 'Ann', password: 'password1' } })).cookie
  const bob = (await call(app, 'POST', '/api/auth/signup', { body: { email: 'bob@x.io', name: 'Bob', password: 'password1' } })).cookie
  const id = (await call(app, 'POST', '/api/trips', { cookie: ann, body: trip })).json.trip.id as string
  assert.equal((await call(app, 'GET', `/api/trips/${id}`, { cookie: ann })).status, 200)
  assert.equal((await call(app, 'GET', '/api/trips', { cookie: ann })).json.trips[0].role, 'owner')
  assert.equal((await call(app, 'GET', `/api/trips/${id}`, { cookie: bob })).status, 404)
  assert.equal((await call(app, 'GET', `/api/trips/${id}/budget`, { cookie: bob })).status, 404)
  assert.equal((await call(app, 'PATCH', `/api/trips/${id}`, { cookie: bob, body: { name: 'x' } })).status, 404)
  assert.equal((await call(app, 'DELETE', `/api/trips/${id}`, { cookie: bob })).status, 404)
  assert.equal((await call(app, 'GET', '/api/trips', { cookie: bob })).json.trips.length, 0)
})

test('personal data stays personal; backups are for the administrator', async () => {
  const app = makeApp()
  const ann = (await call(app, 'POST', '/api/auth/signup', { body: { email: 'ann@x.io', name: 'Ann', password: 'password1' } })).cookie
  const bob = (await call(app, 'POST', '/api/auth/signup', { body: { email: 'bob@x.io', name: 'Bob', password: 'password1' } })).cookie
  const conv = await call(app, 'POST', '/api/assistant/conversations', { cookie: ann, body: { lang: 'zh' } })
  assert.equal(conv.status, 201)
  assert.equal((await call(app, 'GET', `/api/assistant/conversations/${conv.json.id}`, { cookie: bob })).status, 404)
  assert.equal((await call(app, 'GET', '/api/assistant/conversations', { cookie: bob })).json.conversations.length, 0)
  assert.equal((await call(app, 'GET', '/api/assistant/conversations', { cookie: ann })).json.conversations.length, 1)
  assert.equal((await call(app, 'GET', '/api/planner/plans/nope', { cookie: ann })).status, 404)
  assert.equal((await call(app, 'GET', '/api/memories/nope', { cookie: ann })).status, 404)
  assert.equal((await call(app, 'GET', '/api/archive', { cookie: bob })).status, 200)
  assert.equal((await call(app, 'GET', '/api/backup/snapshots', { cookie: bob })).status, 403)
  assert.equal((await call(app, 'GET', '/api/backup/snapshots', { cookie: ann })).status, 200)
  assert.equal((await call(app, 'POST', '/api/landmarks/rebuild', { cookie: bob, body: { scope: 'missing' } })).status, 403)
})

test('password reset: the link is printed for whoever runs the server', async () => {
  const app = makeApp()
  await call(app, 'POST', '/api/auth/signup', { body: { email: 'ann@x.io', name: 'Ann', password: 'password1' } })
  const lines: string[] = []
  const log = console.log
  console.log = (...a: unknown[]) => lines.push(a.join(' '))
  try {
    const r1 = await call(app, 'POST', '/api/auth/forgot', { body: { email: 'ann@x.io' } })
    const r2 = await call(app, 'POST', '/api/auth/forgot', { body: { email: 'nobody@x.io' } })
    assert.deepEqual(r1.json, r2.json, 'same answer whether or not the account exists')
  } finally {
    console.log = log
  }
  const token = lines.join('\n').match(/reset-password\/([A-Za-z0-9_-]+)/)?.[1]
  assert.ok(token)
  const reset = await call(app, 'POST', '/api/auth/reset', { body: { token, password: 'new-password' } })
  assert.equal(reset.status, 200)
  assert.ok(reset.cookie)
  assert.equal((await call(app, 'POST', '/api/auth/login', { body: { email: 'ann@x.io', password: 'new-password' } })).status, 200)
})

test('the dev proxy (localhost:5173 → localhost:8787) is the same app; other sites are not', async () => {
  const app = makeApp()
  const send = (origin: string, host: string) =>
    app.request('/api/auth/signup', { method: 'POST', headers: { origin, host, 'content-type': 'application/json' }, body: JSON.stringify({ email: `${host.length}${origin.length}@x.io`, name: 'A', password: 'password1' }) })
  assert.equal((await send('http://localhost:5173', 'localhost:8787')).status, 201)
  assert.equal((await send('https://evil.example', 'localhost:8787')).status, 403)
  assert.equal((await send('http://localhost:5173', 'abc.trycloudflare.com')).status, 403)
})

test('with SIGNUP_CODE set, only people with the code can sign up (the first account never needs it)', async () => {
  const app = makeApp({ SIGNUP_CODE: 'penang-2026' })
  assert.equal((await call(app, 'GET', '/api/auth/me')).json.signupCode, true)
  assert.equal((await call(app, 'POST', '/api/auth/signup', { body: { email: 'owner@x.io', name: 'O', password: 'password1' } })).status, 201)
  const no = await call(app, 'POST', '/api/auth/signup', { body: { email: 'a@x.io', name: 'A', password: 'password1', code: 'wrong' } })
  assert.equal(no.json.error.code, 'signup_code')
  assert.equal((await call(app, 'POST', '/api/auth/signup', { body: { email: 'a@x.io', name: 'A', password: 'password1', code: ' penang-2026 ' } })).status, 201)
})

test('sharing a trip with a link: viewers read, editors change, owners manage', async () => {
  const app = makeApp({ SIGNUP_CODE: 'secret-code' })
  const ann = (await call(app, 'POST', '/api/auth/signup', { body: { email: 'ann@x.io', name: 'Ann', password: 'password1' } })).cookie
  const id = (await call(app, 'POST', '/api/trips', { cookie: ann, body: trip })).json.trip.id as string
  const link = (await call(app, 'POST', `/api/trips/${id}/links`, { cookie: ann, body: { role: 'viewer' } })).json.link
  assert.ok(link.token)

  const preview = await call(app, 'GET', `/api/invites/${link.token}`)
  assert.equal(preview.status, 200, 'the invite can be opened before signing in')
  assert.equal(preview.json.trip.name, '冰岛')
  assert.equal((await call(app, 'POST', `/api/invites/${link.token}/accept`)).status, 401)

  // Signing up from the link needs no sign-up code and joins the trip.
  const bob = await call(app, 'POST', '/api/auth/signup', { body: { email: 'bob@x.io', name: 'Bob', password: 'password1', inviteToken: link.token } })
  assert.equal(bob.status, 201)
  assert.equal(bob.json.joinedTripId, id)

  assert.equal((await call(app, 'GET', `/api/trips/${id}`, { cookie: bob.cookie })).status, 200)
  assert.equal((await call(app, 'PATCH', `/api/trips/${id}`, { cookie: bob.cookie, body: { name: 'x' } })).status, 403)
  assert.equal((await call(app, 'POST', `/api/trips/${id}/links`, { cookie: bob.cookie, body: { role: 'editor' } })).status, 403)
  const mem = await call(app, 'GET', `/api/trips/${id}/members`, { cookie: bob.cookie })
  assert.equal(mem.json.myRole, 'viewer')
  assert.deepEqual(mem.json.links, [], 'only owners see the links')

  const bobId = mem.json.members.find((m: { email: string }) => m.email === 'bob@x.io').userId
  assert.equal((await call(app, 'PATCH', `/api/trips/${id}/members/${bobId}`, { cookie: ann, body: { role: 'editor' } })).status, 200)
  assert.equal((await call(app, 'PATCH', `/api/trips/${id}`, { cookie: bob.cookie, body: { name: '冰岛之旅' } })).status, 200)
  assert.equal((await call(app, 'DELETE', `/api/trips/${id}`, { cookie: bob.cookie })).status, 403)
  assert.equal((await call(app, 'GET', '/api/trips', { cookie: bob.cookie })).json.trips[0].role, 'editor')

  assert.equal((await call(app, 'DELETE', `/api/trips/${id}/members/me`, { cookie: ann })).json.error.code, 'last_owner')
  assert.equal((await call(app, 'DELETE', `/api/trips/${id}/members/me`, { cookie: bob.cookie })).status, 204)
  assert.equal((await call(app, 'GET', `/api/trips/${id}`, { cookie: bob.cookie })).status, 404)
})

test('the administrator can see and remove accounts; others cannot', async () => {
  const app = makeApp({ APP_URL: 'https://example.ngrok-free.app/' })
  const ann = (await call(app, 'POST', '/api/auth/signup', { body: { email: 'ann@x.io', name: 'Ann', password: 'password1' } })).cookie
  const bob = (await call(app, 'POST', '/api/auth/signup', { body: { email: 'bob@x.io', name: 'Bob', password: 'password1' } })).cookie
  assert.equal((await call(app, 'GET', '/api/auth/me', { cookie: bob })).json.appUrl, 'https://example.ngrok-free.app')
  assert.equal((await call(app, 'GET', '/api/auth/users', { cookie: bob })).status, 403)
  const list = await call(app, 'GET', '/api/auth/users', { cookie: ann })
  assert.deepEqual(list.json.users.map((u: { email: string }) => u.email), ['ann@x.io', 'bob@x.io'])
  const bobId = list.json.users[1].id
  const annId = list.json.users[0].id
  assert.equal((await call(app, 'DELETE', `/api/auth/users/${annId}`, { cookie: ann })).status, 400, 'not yourself')
  assert.equal((await call(app, 'DELETE', `/api/auth/users/${bobId}`, { cookie: ann })).status, 204)
  assert.equal((await call(app, 'GET', '/api/trips', { cookie: bob })).status, 401, 'their sessions end with the account')
})
