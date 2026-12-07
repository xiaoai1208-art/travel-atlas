import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveWebFile, webDistReady } from '../src/lib/staticWeb.ts'

test('the built web app is served from its folder only', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-web-'))
  assert.equal(webDistReady(d), false)
  fs.mkdirSync(path.join(d, 'assets'))
  fs.writeFileSync(path.join(d, 'index.html'), '<!doctype html>')
  fs.writeFileSync(path.join(d, 'assets', 'app.js'), '')
  assert.equal(webDistReady(d), true)
  assert.equal(resolveWebFile(d, '/assets/app.js'), path.join(d, 'assets', 'app.js'))
  assert.equal(resolveWebFile(d, '/../../etc/passwd'), null)
  assert.equal(resolveWebFile(d, '/%2e%2e/%2e%2e/etc/passwd'), null)
  assert.equal(resolveWebFile(d, '/trips/123'), null, 'app routes fall back to index.html')
  assert.equal(resolveWebFile(d, '/'), null)
})
