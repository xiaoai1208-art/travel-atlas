import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placesNear } from '../src/services/geoapify.ts'
import { aiPicks } from '../src/services/aiPicks.ts'
import type { ProviderFetcher } from '../src/providers/fetcher.ts'
import type { Env } from '../src/env.ts'

const feature = (props: Record<string, unknown>) => ({ properties: { lat: 5.41, lon: 100.33, ...props } })

function fetcherWith(handler: (id: string, req: { url?: string; body?: unknown }) => unknown) {
  const calls: Array<{ id: string; url?: string }> = []
  const f = {
    fetchJson: async (id: string, req: { url?: string; body?: unknown }) => {
      calls.push({ id, url: req.url })
      return { data: await handler(id, req) }
    },
  } as unknown as ProviderFetcher
  return { f, calls }
}

test('Geoapify places: names required, OSM details kept, chains ranked last, duplicates dropped', async () => {
  const { f, calls } = fetcherWith(() => ({
    features: [
      feature({ place_id: 'a', name: 'KFC', brand: 'KFC', distance: 100, categories: ['catering.restaurant'] }),
      feature({ place_id: 'b', name: 'Kafe Tek Sen', distance: 400, categories: ['catering.restaurant'], datasource: { raw: { osm_type: 'n', osm_id: 42, opening_hours: 'Mo-Su 12:00-21:00', cuisine: 'chinese;malaysian' } } }),
      feature({ place_id: 'c', distance: 50 }),
      feature({ place_id: 'd', name: 'Kafe Tek Sen', distance: 400, categories: ['catering.restaurant'] }),
    ],
  }))
  const out = await placesNear(f, [5.41, 100.33], 5, 'food', 'zh')
  assert.match(calls[0].url ?? '', /categories=catering\.restaurant/)
  assert.match(calls[0].url ?? '', /filter=circle:100\.33000,5\.41000,5000/)
  assert.deepEqual(out.map((p) => p.id), ['b', 'a'])
  assert.equal(out[0].osmUrl, 'https://www.openstreetmap.org/node/42')
  assert.equal(out[0].openingHours, 'Mo-Su 12:00-21:00')
  assert.deepEqual(out[0].cuisine, ['chinese', 'malaysian'])
  assert.equal(out[1].brand, 'KFC')
})

test('AI picks keep only ids from the real list', async () => {
  const { f } = fetcherWith(() => ({
    choices: [{ message: { content: JSON.stringify({ summary: 'Food town.', picks: [{ id: 'g0', reason: 'Old kopitiam.' }, { id: 'g9', reason: 'Invented.' }, { id: 'g0', reason: 'dup' }], mustTry: [{ name: 'Char kway teow', note: 'Wok-fried noodles' }] }) } }],
  }))
  const env = { GROQ_API_KEY: 'k', OLLAMA_URL: 'http://localhost:11434' } as unknown as Env
  const pois = [{ id: 'real-1', name: 'Kafe Tek Sen', kind: 'food', categories: [], latlng: [0, 0], distanceM: 1, address: null, openingHours: null, website: null, phone: null, cuisine: [], stars: null, brand: null, wikidataId: null, osmUrl: null }] as never
  const r = await aiPicks(f, env, { city: 'George Town', country: 'Malaysia', kind: 'food', lang: 'en', pois, candidates: [] })
  assert.deepEqual(r.picks.map((p) => [p.ref, p.source]), [['real-1', 'geoapify']])
  assert.equal(r.mustTry[0].name, 'Char kway teow')
  assert.equal(r.summary, 'Food town.')
})

test('multi-city names are all Chinese or all English, never mixed', async () => {
  const { joinNames } = await import('../src/assistant/service.ts')
  assert.equal(joinNames([{ name: '雷克雅未克', nameEn: 'Reykjavík' }, { name: '阿克雷里', nameEn: 'Akureyri' }], 'zh'), '雷克雅未克 · 阿克雷里')
  assert.equal(joinNames([{ name: '雷克雅未克', nameEn: 'Reykjavík' }, { name: 'Höfn', nameEn: 'Höfn' }, { name: 'Akureyri' }], 'zh'), 'Reykjavík · Höfn · Akureyri')
  assert.equal(joinNames([{ name: '东京', nameEn: 'Tokyo' }, { name: '京都', nameEn: 'Kyoto' }], 'en'), 'Tokyo · Kyoto')
})
