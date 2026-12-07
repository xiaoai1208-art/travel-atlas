import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testDb } from './helpers.ts'
import {
  authenticate,
  changePassword,
  createPasswordReset,
  createSession,
  createUser,
  deleteSession,
  hashPassword,
  resetPassword,
  sha256,
  userForToken,
  verifyPassword,
} from '../src/services/auth.ts'
import { addMember, requireTripRole, roleForTripRequest, roleOf } from '../src/services/access.ts'
import { createTrip, listTrips } from '../src/repos/trips.ts'
import { createMemory, listMemories } from '../src/repos/memories.ts'
import { buildArchive, manualCountries, setManualCountries } from '../src/services/archive.ts'
import { RateLimiter } from '../src/lib/rateLimit.ts'

const trip = { name: '冰岛', destinationName: '雷克雅未克', countryCode: 'IS', startDate: '2026-12-08', endDate: '2026-12-12', travellers: 2, currency: 'ISK' }

test('passwords are hashed with scrypt and checked in constant time', async () => {
  const h = await hashPassword('correct horse')
  assert.match(h, /^scrypt\$16384\$8\$1\$/)
  assert.equal(await verifyPassword('correct horse', h), true)
  assert.equal(await verifyPassword('correct hors', h), false)
  assert.notEqual(await hashPassword('correct horse'), h, 'salted')
  assert.equal(await verifyPassword('x', 'not-a-hash'), false)
})

test('the first account is the administrator and takes over data made before accounts', async () => {
  const db = testDb()
  const old = createTrip(db, trip)
  createMemory(db, { tripId: old.id, title: '极光' })
  setManualCountries(db, ['JP'])
  const a = await createUser(db, { email: ' Ann@Example.com ', name: 'Ann', password: 'password1' })
  assert.equal(a.email, 'ann@example.com')
  assert.equal(a.isAdmin, true)
  assert.equal(roleOf(db, old.id, a.id), 'owner')
  assert.equal(listMemories(db, null, a.id).length, 1)
  assert.deepEqual(manualCountries(db, a.id), ['JP'])
  const b = await createUser(db, { email: 'bob@example.com', name: 'Bob', password: 'password2' })
  assert.equal(b.isAdmin, false)
  assert.equal(listTrips(db, b.id).length, 0, 'nothing is shared with the second account')
  await assert.rejects(createUser(db, { email: 'ANN@example.com', name: 'x', password: 'password3' }), /already exists/)
  await assert.rejects(createUser(db, { email: 'c@example.com', name: 'x', password: 'short' }), /at least 8/)
  await assert.rejects(createUser(db, { email: 'not-an-email', name: 'x', password: 'password3' }), /valid e-mail/)
})

test('sessions: only a hash is stored, logout and password change end them', async () => {
  const db = testDb()
  const u = await createUser(db, { email: 'a@x.io', name: 'A', password: 'password1' })
  assert.equal(await authenticate(db, 'A@x.io', 'password1').then((x) => x?.id), u.id)
  assert.equal(await authenticate(db, 'a@x.io', 'wrong-pass'), null)
  assert.equal(await authenticate(db, 'nobody@x.io', 'password1'), null)
  const s1 = createSession(db, u.id, 'test')
  const s2 = createSession(db, u.id, 'phone')
  assert.equal(userForToken(db, s1.token)?.id, u.id)
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?').get(s1.token) as { n: number }).n, 0, 'raw token not stored')
  assert.equal(userForToken(db, 'made-up'), null)
  deleteSession(db, s1.token)
  assert.equal(userForToken(db, s1.token), null)
  const s3 = createSession(db, u.id)
  await assert.rejects(changePassword(db, u.id, 'wrong-pass', 'password9'), /not correct/)
  await changePassword(db, u.id, 'password1', 'password9', sha256(s3.token))
  assert.equal(userForToken(db, s2.token), null, 'other browsers signed out')
  assert.equal(userForToken(db, s3.token)?.id, u.id, 'this browser stays signed in')
  db.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'").run()
  assert.equal(userForToken(db, s3.token), null, 'expired')
})

test('password reset links work once and sign everyone out', async () => {
  const db = testDb()
  const u = await createUser(db, { email: 'a@x.io', name: 'A', password: 'password1' })
  const s = createSession(db, u.id)
  assert.equal(createPasswordReset(db, 'nobody@x.io'), null)
  const r = createPasswordReset(db, 'A@X.io')!
  await assert.rejects(resetPassword(db, r.token, 'short'), /at least 8/)
  await resetPassword(db, r.token, 'brand-new-pass')
  assert.equal(userForToken(db, s.token), null)
  assert.equal((await authenticate(db, 'a@x.io', 'brand-new-pass'))?.id, u.id)
  await assert.rejects(resetPassword(db, r.token, 'another-pass'), /invalid or has expired/)
  const r2 = createPasswordReset(db, 'a@x.io')!
  db.prepare("UPDATE password_resets SET expires_at = '2000-01-01T00:00:00.000Z' WHERE used_at IS NULL").run()
  await assert.rejects(resetPassword(db, r2.token, 'another-pass'), /expired/)
})

test('roles: what each request on a trip needs', async () => {
  assert.equal(roleForTripRequest('GET', ''), 'viewer')
  assert.equal(roleForTripRequest('GET', '/members'), 'viewer')
  assert.equal(roleForTripRequest('PATCH', ''), 'editor')
  assert.equal(roleForTripRequest('POST', '/days/d1/activities'), 'editor')
  assert.equal(roleForTripRequest('POST', '/expenses'), 'editor')
  assert.equal(roleForTripRequest('DELETE', '/activities/a1'), 'editor')
  assert.equal(roleForTripRequest('DELETE', ''), 'owner')
  assert.equal(roleForTripRequest('POST', '/links'), 'owner')
  assert.equal(roleForTripRequest('PATCH', '/members/u2'), 'owner')
  assert.equal(roleForTripRequest('DELETE', '/members/me'), 'viewer')

  const db = testDb()
  const a = await createUser(db, { email: 'a@x.io', name: 'A', password: 'password1' })
  const b = await createUser(db, { email: 'b@x.io', name: 'B', password: 'password1' })
  const t = createTrip(db, trip, a.id)
  assert.throws(() => requireTripRole(db, t.id, b, 'viewer'), /not found/)
  addMember(db, t.id, b.id, 'viewer')
  assert.equal(requireTripRole(db, t.id, b, 'viewer'), 'viewer')
  assert.throws(() => requireTripRole(db, t.id, b, 'editor'), /view this trip but not change/)
  assert.equal(addMember(db, t.id, b.id, 'editor'), 'editor')
  assert.equal(addMember(db, t.id, b.id, 'viewer'), 'editor', 'a higher role is kept')
  assert.equal(listTrips(db, b.id)[0].role, 'editor')
  assert.equal(listTrips(db, b.id)[0].memberCount, 2)
  assert.equal(listTrips(db, a.id)[0].role, 'owner')
})

test('the archive only counts your own trips and memories', async () => {
  const db = testDb()
  const a = await createUser(db, { email: 'a@x.io', name: 'A', password: 'password1' })
  const b = await createUser(db, { email: 'b@x.io', name: 'B', password: 'password1' })
  const ta = createTrip(db, { ...trip, startDate: '2025-04-01', endDate: '2025-04-03' }, a.id)
  createTrip(db, { ...trip, countryCode: 'JP', startDate: '2025-05-01', endDate: '2025-05-03' }, b.id)
  addMember(db, ta.id, b.id, 'viewer')
  createMemory(db, { tripId: ta.id, title: 'A note' }, a.id)
  createMemory(db, { tripId: ta.id, title: 'B note' }, b.id)
  setManualCountries(db, ['FR'], b.id)
  const arA = buildArchive(db, '2026-12-01', a.id)
  assert.equal(arA.trips.length, 1)
  assert.equal(arA.stats.memories, 1)
  assert.equal(arA.trips[0].memories, 1)
  assert.deepEqual(arA.countries.map((c) => c.code), ['IS'])
  const arB = buildArchive(db, '2026-12-01', b.id)
  assert.equal(arB.trips.length, 2, 'a shared trip is part of your history')
  assert.deepEqual(arB.countries.map((c) => c.code).sort(), ['FR', 'IS', 'JP'])
  assert.equal(listMemories(db, ta.id, a.id).length, 1)
})

test('rate limiter blocks after the limit until the window passes', () => {
  const rl = new RateLimiter(2, 60_000)
  rl.hit('k', 0)
  rl.hit('k', 1000)
  assert.throws(() => rl.hit('k', 2000), /Too many attempts/)
  rl.hit('k', 61_000)
  rl.reset('k')
  rl.hit('k', 61_500)
})

test('deleting an account removes what is only theirs and hands over administration', async () => {
  const { deleteAccount, getUser } = await import('../src/services/auth.ts')
  const db = testDb()
  const a = await createUser(db, { email: 'a@x.io', name: 'A', password: 'password1' })
  const b = await createUser(db, { email: 'b@x.io', name: 'B', password: 'password1' })
  const ta = createTrip(db, trip, a.id)
  const tb = createTrip(db, trip, b.id)
  createMemory(db, { tripId: ta.id, title: 'mine' }, a.id)
  const removed: string[] = []
  await assert.rejects(deleteAccount(db, '/tmp', a.id, 'wrong-pass', (_d, f) => removed.push(f)), /not correct/)
  await deleteAccount(db, '/tmp', a.id, 'password1', (_d, f) => removed.push(f))
  assert.equal(getUser(db, a.id), null)
  assert.equal(listTrips(db).map((t) => t.id).join(), tb.id, 'only their own trip is gone')
  assert.equal(listMemories(db).length, 0)
  assert.equal(getUser(db, b.id)?.isAdmin, true, 'the remaining account becomes administrator')
})

test('invite links: anyone signed in with the link joins with its role, until it is turned off', async () => {
  const { activeLinks, createLink, joinByLink, listMembers, previewLink, removeMember, revokeLink, setMemberRole } = await import('../src/services/invites.ts')
  const db = testDb()
  const ann = await createUser(db, { email: 'ann@x.io', name: 'Ann', password: 'password1' })
  const bob = await createUser(db, { email: 'bob@x.io', name: 'Bob', password: 'password1' })
  const cat = await createUser(db, { email: 'cat@x.io', name: 'Cat', password: 'password1' })
  const t = createTrip(db, trip, ann.id)

  const edit = createLink(db, t.id, ann, 'editor')
  const view = createLink(db, t.id, ann, 'viewer')
  assert.equal(activeLinks(db, t.id).length, 2)
  const p = previewLink(db, edit.token)
  assert.equal(p.status, 'active')
  assert.equal(p.trip.name, '冰岛')
  assert.equal(p.invitedBy, 'Ann')
  assert.throws(() => previewLink(db, 'made-up'), /not valid/)

  assert.deepEqual(joinByLink(db, edit.token, bob), { tripId: t.id, role: 'editor' })
  assert.deepEqual(joinByLink(db, view.token, cat), { tripId: t.id, role: 'viewer' })
  assert.deepEqual(joinByLink(db, view.token, bob), { tripId: t.id, role: 'editor' }, 'a higher role is kept')
  assert.equal(activeLinks(db, t.id).find((l) => l.role === 'editor')?.uses, 1)

  // A new editor link replaces the old one; turning a link off keeps the people already in.
  const edit2 = createLink(db, t.id, ann, 'editor')
  assert.equal(previewLink(db, edit.token).status, 'revoked')
  revokeLink(db, t.id, edit2.id)
  const dan = await createUser(db, { email: 'dan@x.io', name: 'Dan', password: 'password1' })
  assert.throws(() => joinByLink(db, edit2.token, dan), /turned off/)
  assert.equal(roleOf(db, t.id, bob.id), 'editor')
  db.prepare("UPDATE trip_invites SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(view.id)
  assert.throws(() => joinByLink(db, view.token, dan), /expired/)
  assert.deepEqual(joinByLink(db, view.token, cat), { tripId: t.id, role: 'viewer' }, 'already on the trip: no error')

  assert.deepEqual(
    listMembers(db, t.id).map((m) => [m.name, m.role]),
    [
      ['Ann', 'owner'],
      ['Bob', 'editor'],
      ['Cat', 'viewer'],
    ],
  )
  assert.throws(() => removeMember(db, t.id, ann.id), /at least one owner/)
  assert.throws(() => setMemberRole(db, t.id, ann.id, 'editor'), /at least one owner/)
  removeMember(db, t.id, cat.id)
  assert.equal(listTrips(db, cat.id).length, 0)
})
