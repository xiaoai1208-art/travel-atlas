import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findPhotos } from '../src/services/photoFill.ts'
import type { ProviderFetcher } from '../src/providers/fetcher.ts'

type Page = { title: string; index?: number; imageinfo: Array<{ width: number; height: number; mime: string }>; coordinates?: Array<{ dist: number }> }

/** Commons answers keyed by which kind of lookup the URL is. */
function fetcherWith(answers: { depicts?: Page[]; category?: Page[]; search?: Page[]; nearby?: Page[] }, unlicensed: string[] = []) {
  const calls: string[] = []
  const fetcher = {
    async fetchJson(_id: string, req: { url: string }) {
      const url = decodeURIComponent(req.url)
      calls.push(url)
      if (url.includes('extmetadata')) {
        const titles = url.split('titles=')[1].split('|')
        const pages = Object.fromEntries(
          titles.map((t, i) => [
            String(i),
            {
              title: t,
              imageinfo: [
                {
                  descriptionurl: `https://commons.wikimedia.org/wiki/${t}`,
                  width: 1600,
                  height: 1000,
                  extmetadata: unlicensed.includes(t.replace(/^File:/, '')) ? {} : { Artist: { value: 'Someone' }, LicenseShortName: { value: 'CC BY-SA 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' } },
                },
              ],
            },
          ]),
        )
        return { data: { query: { pages } } }
      }
      const pick = url.includes('haswbstatement:P180') ? answers.depicts : url.includes('categorymembers') ? answers.category : url.includes('intitle:') ? answers.search : url.includes('geosearch') ? answers.nearby : undefined
      return { data: { query: { pages: Object.fromEntries((pick ?? []).map((p, i) => [String(i), { index: i, ...p }])) } } }
    },
  } as unknown as ProviderFetcher
  return { fetcher, calls }
}

const jpg = (title: string, width = 1600, height = 1000, dist?: number): Page => ({
  title: `File:${title}`,
  imageinfo: [{ width, height, mime: 'image/jpeg' }],
  ...(dist !== undefined ? { coordinates: [{ dist }] } : {}),
})

test('a photo tagged as showing the item comes first', async () => {
  const { fetcher, calls } = fetcherWith({ depicts: [jpg('Nasi lemak.jpg')], nearby: [jpg('Street.jpg')] })
  const [p] = await findPhotos(fetcher, [{ qid: 'Q1', names: ['Nasi lemak'], coords: [3, 101] }])
  assert.equal(p?.file, 'Nasi lemak.jpg')
  assert.equal(p?.via, 'depicts')
  assert.equal(p?.author, 'Someone')
  assert.ok(!calls.some((u) => u.includes('geosearch')), 'stops at the first method that finds one')
})

test('maps, logos, drawings, PNGs and tiny files are never used', async () => {
  const { fetcher } = fetcherWith({
    depicts: [jpg('Location map of X.jpg'), jpg('X logo.jpg'), jpg('Drawing of X 1850.jpg'), { title: 'File:X.png', imageinfo: [{ width: 2000, height: 1200, mime: 'image/png' }] }, jpg('X small.jpg', 300, 200)],
  })
  const [p] = await findPhotos(fetcher, [{ qid: 'Q1', names: ['X'], noNearby: true }])
  assert.equal(p, null)
})

test('falls back to the Commons category, then a file named after the dish', async () => {
  const cat = fetcherWith({ category: [jpg('Packaging of Milo.jpg'), jpg('Milo dinosaur in a glass.jpg')] })
  const [a] = await findPhotos(cat.fetcher, [{ qid: 'Q2', commonsCategory: 'Milo (drink)', names: ['Milo'], reject: /packag/i, noNearby: true }])
  assert.equal(a?.file, 'Milo dinosaur in a glass.jpg')
  assert.equal(a?.via, 'category')

  const search = fetcherWith({ search: [jpg('Market in Penang.jpg'), jpg('Char kway teow, Penang.jpg')] })
  const [b] = await findPhotos(search.fetcher, [{ qid: 'Q3', names: ['Char kway teow'], noNearby: true }])
  assert.equal(b?.file, 'Char kway teow, Penang.jpg', 'the file name must name the dish')
  assert.equal(b?.via, 'search')
})

test('nearby photos say how far away they were taken; unlicensed files are skipped', async () => {
  const { fetcher } = fetcherWith({ nearby: [jpg('Far.jpg', 1600, 1000, 250), jpg('Close.jpg', 1600, 1000, 40)] }, ['Close.jpg'])
  const [p] = await findPhotos(fetcher, [{ qid: 'Q4', names: ['Some shrine'], coords: [5.4, 100.3] }])
  assert.equal(p?.file, 'Far.jpg')
  assert.equal(p?.via, 'nearby')
  assert.equal(p?.distanceM, 250)
})

test('nothing found stays empty (no unrelated picture)', async () => {
  const { fetcher } = fetcherWith({})
  assert.deepEqual(await findPhotos(fetcher, [{ qid: 'Q5', names: ['Nothing'], coords: [0, 0] }]), [null])
})
