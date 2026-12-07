import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { migrations } from '../src/db/migrations.ts'
import { buildProfile, getProfile, isUsableImageFile, rankCandidates, saveProfile } from '../src/services/landmarks.ts'
import type { ProviderFetcher } from '../src/providers/fetcher.ts'

type Item = { qid: string; sl: number; types: string[]; nc?: number; imgs: string[]; en: string; zh?: string; whs?: boolean; pop?: boolean; dis?: boolean }

/** Fake fetcher that answers Wikidata search / SPARQL / Commons calls from fixtures. */
function fakeFetcher(items: Item[], searchHits: string[], allowedTypes: string[], licensed: Record<string, [number, number]>) {
  const calls: string[] = []
  const byId = new Map(items.map((i) => [i.qid, i]))
  const fetcher = {
    async fetchJson(_id: string, req: { url: string }) {
      calls.push(req.url)
      const u = new URL(req.url)
      let data: unknown
      if (u.hostname === 'www.wikidata.org') {
        data = { query: { search: searchHits.map((title) => ({ title })) } }
      } else if (u.hostname === 'query.wikidata.org') {
        const q = u.searchParams.get('query')!
        if (q.includes('wdt:P279*')) {
          const asked = [...q.matchAll(/wd:(Q\d+)/g)].map((m) => m[1])
          data = { results: { bindings: asked.filter((t) => allowedTypes.includes(t)).map((t) => ({ t: { value: `http://www.wikidata.org/entity/${t}` }, root: { value: 'http://www.wikidata.org/entity/Q811979' } })) } }
        } else {
          const asked = [...q.split('VALUES ?i {')[1].split('}')[0].matchAll(/wd:(Q\d+)/g)].map((m) => m[1])
          const v = (value: string) => ({ value })
          data = {
            results: {
              bindings: asked
                .map((q) => byId.get(q))
                .filter((x) => !!x)
                .map((i) => ({
                  i: v(`http://www.wikidata.org/entity/${i!.qid}`),
                  sitelinks: v(String(i!.sl)),
                  types: v(i!.types.map((t) => `http://www.wikidata.org/entity/${t}`).join(' ')),
                  nc: v(String(i!.nc ?? 1)),
                  imgs: v(i!.imgs.map((f) => `http://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(f)}`).join('|')),
                  nameEn: v(i!.en),
                  ...(i!.zh ? { nameZhHans: v(i!.zh) } : {}),
                  whs: v(String(!!i!.whs)),
                  pop: v(String(!!i!.pop)),
                  dis: v(String(!!i!.dis)),
                })),
            },
          }
        }
      } else if (u.hostname === 'commons.wikimedia.org') {
        const titles = u.searchParams.get('titles')!.split('|')
        const pages: Record<string, unknown> = {}
        titles.forEach((t, n) => {
          const file = t.replace(/^File:/, '')
          const size = licensed[file]
          pages[String(n)] = size
            ? { title: t, imageinfo: [{ descriptionurl: `https://commons.wikimedia.org/wiki/${t}`, width: size[0], height: size[1], extmetadata: { Artist: { value: '<a>Jane</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }] }
            : { title: t, missing: '' }
        })
        data = { query: { pages } }
      } else throw new Error(`unexpected ${req.url}`)
      return { data, provider: 'wikidata', fetchedAt: new Date().toISOString(), cached: false, stale: false }
    },
  }
  return { fetcher: fetcher as unknown as ProviderFetcher, calls }
}

test('image file filter rejects maps, flags and vector files', () => {
  assert.equal(isUsableImageFile('Tour Eiffel Wikimedia Commons.jpg'), true)
  assert.equal(isUsableImageFile('Kenya - Location Map (2013) - KEN - UNOCHA.svg'), false)
  assert.equal(isUsableImageFile('Flag of Japan.png'), false)
  assert.equal(isUsableImageFile('Japan map.jpg'), false)
  assert.equal(isUsableImageFile('Mapleton church.jpg'), true)
})

test('ranking: most-linked landmark wins; settlements, dissolved, denied and border items handled', () => {
  const base = { nc: 1, imgs: ['x.jpg'], en: 'x' }
  const items = [
    { ...base, qid: 'Q1', sitelinks: 200, types: ['Qcity'], countryCount: 1, images: ['a.jpg'], nameEn: 'Big City', nameZh: null, whs: false, hasPopulation: true, dissolved: false },
    { ...base, qid: 'Q2', sitelinks: 150, types: ['Qtower'], countryCount: 1, images: ['b.jpg'], nameEn: 'Tower', nameZh: null, whs: false, hasPopulation: false, dissolved: false },
    { ...base, qid: 'Q3', sitelinks: 300, types: ['Qmountain'], countryCount: 2, images: ['c.jpg'], nameEn: 'Border peak', nameZh: null, whs: false, hasPopulation: false, dissolved: false },
    { ...base, qid: 'Q4', sitelinks: 180, types: ['Q1248784'], countryCount: 1, images: ['d.jpg'], nameEn: 'Airport', nameZh: null, whs: false, hasPopulation: false, dissolved: false },
    { ...base, qid: 'Q5', sitelinks: 170, types: ['Qtower'], countryCount: 1, images: ['e.jpg'], nameEn: 'Gone tower', nameZh: null, whs: false, hasPopulation: false, dissolved: true },
    { ...base, qid: 'Q6', sitelinks: 120, types: ['Qother'], countryCount: 1, images: ['f.jpg'], nameEn: 'Heritage site', nameZh: null, whs: true, hasPopulation: false, dissolved: false },
    { ...base, qid: 'Q7', sitelinks: 160, types: ['Qtower'], countryCount: 1, images: ['Locator map.svg'], nameEn: 'No photo', nameZh: null, whs: false, hasPopulation: false, dissolved: false },
  ]
  const kinds = { built: new Set(['Qtower', 'Q1248784']), natural: new Set(['Qmountain']) }
  const ranked = rankCandidates(items, kinds, { penaliseMultiCountry: true })
  assert.deepEqual(ranked.map((r) => r.qid), ['Q2', 'Q6', 'Q3'])
})

test('ranking: seas shared by many countries are excluded; built beats natural at similar fame', () => {
  const mk = (qid: string, sitelinks: number, types: string[], countryCount = 1) => ({
    qid, sitelinks, types, countryCount, images: ['x.jpg'], nameEn: qid, nameZh: null, whs: false, hasPopulation: false, dissolved: false,
  })
  const kinds = { built: new Set(['Qtower']), natural: new Set(['Qsea', 'Qmountain']) }
  const ranked = rankCandidates([mk('Gulf', 300, ['Qsea'], 8), mk('Peak', 110, ['Qmountain']), mk('Tower', 100, ['Qtower'])], kinds, { penaliseMultiCountry: true })
  assert.deepEqual(ranked.map((r) => r.qid), ['Tower', 'Peak'])
})

test('curated mapping is used with the landmark photo and credit', async () => {
  const { fetcher } = fakeFetcher(
    [
      { qid: 'Q83063', sl: 90, types: ['Q11303'], imgs: ['Petronas portrait.jpg', 'Petronas wide.jpg'], en: 'Petronas Towers', zh: '双峰塔' },
      { qid: 'Q1954873', sl: 20, types: ['Q41176'], imgs: ['Stadthuys.jpg'], en: 'Stadthuys' },
    ],
    [],
    [],
    { 'Petronas portrait.jpg': [1000, 1500], 'Petronas wide.jpg': [1600, 900], 'Stadthuys.jpg': [800, 600] },
  )
  const p = await buildProfile(fetcher, { type: 'country', key: 'MY', countryQid: 'Q833' }, { primary: 'Q83063', secondary: ['Q1954873'] })
  assert.equal(p.status, 'curated')
  assert.equal(p.primary?.nameZh, '双峰塔')
  assert.equal(p.image?.file, 'Petronas wide.jpg', 'landscape photo preferred')
  assert.equal(p.image?.author, 'Jane')
  assert.equal(p.image?.licence, 'CC BY-SA 4.0')
  assert.deepEqual(p.secondary.map((s) => s.nameEn), ['Stadthuys'])
})

test('automatic pick skips a top landmark without a licensed photo, and falls back to none', async () => {
  const items: Item[] = [
    { qid: 'Q10', sl: 120, types: ['Q9001'], imgs: ['Unlicensed.jpg'], en: 'Famous tower' },
    { qid: 'Q11', sl: 80, types: ['Q9001'], imgs: ['Good.jpg'], en: 'Second tower' },
    { qid: 'Q12', sl: 300, types: ['Q9002'], imgs: ['City.jpg'], en: 'A city', pop: true },
  ]
  const { fetcher } = fakeFetcher(items, ['Q10', 'Q11', 'Q12'], ['Q9001'], { 'Good.jpg': [1200, 800], 'City.jpg': [1200, 800] })
  const p = await buildProfile(fetcher, { type: 'country', key: 'XX', countryQid: 'Q1' }, undefined)
  assert.equal(p.status, 'auto')
  assert.equal(p.primary?.qid, 'Q11')
  assert.match(p.method, /rank 2/)

  const empty = fakeFetcher([], [], [], {})
  const none = await buildProfile(empty.fetcher, { type: 'country', key: 'TV', countryQid: 'Q672' }, undefined)
  assert.equal(none.status, 'none')
  assert.equal(none.image, null)
})

test('profiles persist and reload', async () => {
  const db = new DatabaseSync(':memory:')
  for (const m of migrations) db.exec(m.sql)
  const { fetcher } = fakeFetcher([{ qid: 'Q243', sl: 191, types: ['Q1440476'], imgs: ['Tour Eiffel.jpg'], en: 'Eiffel Tower', zh: '埃菲尔铁塔' }], [], [], { 'Tour Eiffel.jpg': [1200, 1800] })
  const p = await buildProfile(fetcher, { type: 'city', key: 'Q90', latlng: [48.85, 2.35], population: 2_100_000 }, { primary: 'Q243' })
  saveProfile(db as never, p)
  const back = getProfile(db as never, 'city', 'Q90')!
  assert.equal(back.primary?.nameZh, '埃菲尔铁塔')
  assert.equal(back.image?.author, 'Jane')
  assert.match(back.image!.url, /upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/.*\/960px-Tour_Eiffel\.jpg$/)
})

test('low-resolution photos: next landmark preferred, floor respected', async () => {
  const items: Item[] = [
    { qid: 'Q20', sl: 200, types: ['Q9001'], imgs: ['Tiny.jpg'], en: 'Famous but tiny photo' },
    { qid: 'Q21', sl: 150, types: ['Q9001'], imgs: ['Sharp.jpg'], en: 'Second with sharp photo' },
  ]
  const { fetcher } = fakeFetcher(items, ['Q20', 'Q21'], ['Q9001'], { 'Tiny.jpg': [640, 480], 'Sharp.jpg': [3000, 2000] })
  const p = await buildProfile(fetcher, { type: 'country', key: 'AL', countryQid: 'Q222' }, undefined)
  assert.equal(p.primary?.qid, 'Q21')

  const only = fakeFetcher([items[0]], ['Q20'], ['Q9001'], { 'Tiny.jpg': [640, 480] })
  const q = await buildProfile(only.fetcher, { type: 'country', key: 'AL', countryQid: 'Q222' }, undefined)
  assert.equal(q.primary?.qid, 'Q20')
  assert.match(q.method, /low resolution/)

  const tooSmall = fakeFetcher([{ ...items[0], imgs: ['Thumb.jpg'] }], ['Q20'], ['Q9001'], { 'Thumb.jpg': [400, 300] })
  assert.equal((await buildProfile(tooSmall.fetcher, { type: 'country', key: 'AL', countryQid: 'Q222' }, undefined)).status, 'none')
})

test('curated: falls back to a secondary landmark when the primary photo is low resolution', async () => {
  const { fetcher } = fakeFetcher(
    [
      { qid: 'Q30', sl: 100, types: ['Q9001'], imgs: ['Low.jpg'], en: 'Primary' },
      { qid: 'Q31', sl: 50, types: ['Q9001'], imgs: ['High.jpg'], en: 'Secondary' },
    ],
    [],
    [],
    { 'Low.jpg': [700, 500], 'High.jpg': [4000, 3000] },
  )
  const p = await buildProfile(fetcher, { type: 'country', key: 'XX', countryQid: 'Q1' }, { primary: 'Q30', secondary: ['Q31'] })
  assert.equal(p.status, 'curated')
  assert.equal(p.primary?.qid, 'Q31')
  assert.deepEqual(p.secondary.map((s) => s.qid), ['Q30'])
})

test('a tall landmark photo is swapped for a landscape photo of the same landmark from Commons', async () => {
  const { fetcher: base, calls } = fakeFetcher(
    [{ qid: 'Q12495', sl: 150, types: ['Q11303'], imgs: ['Burj tall.jpg'], en: 'Burj Khalifa', zh: '哈利法塔' }],
    [],
    [],
    { 'Burj tall.jpg': [1500, 4000], 'Dubai skyline with Burj Khalifa.jpg': [3200, 1800], 'Random street.jpg': [3000, 1700] },
  )
  const fetcher = {
    async fetchJson(id: string, req: { url: string }) {
      if (req.url.includes('generator=search')) {
        calls.push(req.url)
        const quality = req.url.includes('QualityImage')
        const hits = quality
          ? []
          : [
              { title: 'File:Random street.jpg', index: 1, imageinfo: [{ width: 3000, height: 1700 }] },
              { title: 'File:Dubai skyline with Burj Khalifa.jpg', index: 2, imageinfo: [{ width: 3200, height: 1800 }] },
              { title: 'File:Burj from below.jpg', index: 3, imageinfo: [{ width: 1500, height: 4000 }] },
            ]
        return { data: { query: { pages: Object.fromEntries(hits.map((h, i) => [String(i), h])) } }, provider: 'commons', fetchedAt: '', cached: false, stale: false }
      }
      return base.fetchJson(id, req)
    },
  } as unknown as ProviderFetcher
  const p = await buildProfile(fetcher, { type: 'country', key: 'AE', countryQid: 'Q878' }, { primary: 'Q12495' })
  assert.equal(p.primary?.nameZh, '哈利法塔', 'still the same landmark')
  assert.equal(p.image?.file, 'Dubai skyline with Burj Khalifa.jpg', 'landscape photo naming the landmark wins')
  assert.ok(calls.some((u) => u.includes('haswbstatement%3AP180%3DQ12495')))
})
