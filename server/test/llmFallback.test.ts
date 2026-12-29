import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aiTargets, completeJson } from '../src/assistant/llm.ts'
import { ProviderError } from '../src/lib/errors.ts'
import type { Env } from '../src/env.ts'
import type { ProviderFetcher } from '../src/providers/fetcher.ts'

const env = (e: Record<string, string>) => ({ OLLAMA_URL: 'http://localhost:11434', ...e }) as unknown as Env
const completion = (obj: unknown) => ({ choices: [{ message: { content: JSON.stringify(obj) } }] })
const schema = { name: 'x', schema: { type: 'object', properties: { ok: { type: 'boolean' } } } }

function fetcher(answer: (id: string, body: { model: string; response_format?: { type: string }; messages: Array<{ content: string }> }) => unknown) {
  const calls: Array<{ id: string; model: string; format?: string; system: string }> = []
  const f = {
    fetchJson: async (id: string, req: { body: { model: string; response_format?: { type: string }; messages: Array<{ content: string }> } }) => {
      calls.push({ id, model: req.body.model, format: req.body.response_format?.type, system: req.body.messages[0].content })
      return { data: answer(id, req.body) }
    },
    usageToday: () => ({ calls: 0, errors: 0 }),
  } as unknown as ProviderFetcher
  return { f, calls }
}

test('Groq is tried after Gemini only when its key is set', () => {
  assert.deepEqual(aiTargets(env({ GEMINI_API_KEY: 'g' })).map((t) => t.provider), ['gemini'])
  assert.deepEqual(aiTargets(env({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' })).map((t) => t.provider), ['gemini', 'groq'])
  assert.deepEqual(aiTargets(env({ GROQ_API_KEY: 'q' })).map((t) => t.provider), ['groq'])
})

test('all Gemini models out of quota: the answer comes from Groq', async () => {
  const { f, calls } = fetcher((id) => {
    if (id === 'gemini') throw new ProviderError('gemini', 'upstream_error', 'Google Gemini HTTP 429 RESOURCE_EXHAUSTED')
    return completion({ ok: true })
  })
  const out = await completeJson<{ ok: boolean }>(f, env({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }), [{ role: 'user', content: 'hi' }], 500, schema)
  assert.equal(out.ok, true)
  assert.deepEqual(calls.map((c) => c.id), ['gemini', 'gemini', 'gemini', 'groq'])
  assert.equal(calls[3].model, 'openai/gpt-oss-120b')
  assert.equal(calls[3].format, 'json_schema')
})

test("the app's own daily cap skips the service's other models", async () => {
  const { f, calls } = fetcher((id) => {
    if (id === 'gemini') throw new ProviderError('gemini', 'quota_exceeded', 'Daily limit reached for Google Gemini.')
    return completion({ ok: true })
  })
  await completeJson(f, env({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }), [{ role: 'user', content: 'hi' }], 500, schema)
  assert.deepEqual(calls.map((c) => c.id), ['gemini', 'groq'])
})

test('a Groq model without schema support gets JSON mode with the schema in the prompt', async () => {
  const { f, calls } = fetcher((_id, body) => {
    if (body.model === 'openai/gpt-oss-120b') throw new ProviderError('groq', 'rate_limited', 'Groq HTTP 429')
    return completion({ ok: true })
  })
  await completeJson(f, env({ GROQ_API_KEY: 'q' }), [{ role: 'user', content: 'hi' }], 500, schema)
  assert.equal(calls[1].model, 'llama-3.3-70b-versatile')
  assert.equal(calls[1].format, 'json_object')
  assert.match(calls[1].system, /JSON schema/)
})

test('a real error (bad request) is not hidden by trying Groq', async () => {
  const { f, calls } = fetcher((id) => {
    if (id === 'gemini') throw new ProviderError('gemini', 'upstream_error', 'Google Gemini HTTP 400 bad request')
    return completion({ ok: true })
  })
  await assert.rejects(completeJson(f, env({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }), [{ role: 'user', content: 'hi' }], 500, schema), /HTTP 400/)
  assert.equal(calls.length, 1)
})

test("Gemini's quota day turns at midnight Pacific, others at midnight UTC", async () => {
  const { quotaDay } = await import('../src/providers/fetcher.ts')
  // 16:05 in Kuala Lumpur = 08:05 UTC = 00:05 Pacific: a new Gemini day, the same UTC day as the morning.
  const at = new Date('2026-12-29T08:05:00Z')
  assert.equal(quotaDay('gemini', at), '2026-12-29 PT')
  assert.equal(quotaDay('gemini', new Date('2026-12-29T07:55:00Z')), '2026-12-28 PT')
  assert.equal(quotaDay('groq', at), '2026-12-29')
})
