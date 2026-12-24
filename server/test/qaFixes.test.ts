import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testDb } from './helpers.ts'
import { createActivity, createTrip, getTripDetail, setTripNotesAlt, updateActivity, updateDayNotes, updateTrip } from '../src/repos/trips.ts'
import { dietInText, lessWalkingInText, peopleInText } from '../src/assistant/textRules.ts'
import { tripWideChanges } from '../src/assistant/service.ts'
import type { Brief } from '../src/assistant/types.ts'
import { classify, servesDiet } from '../src/planner/categories.ts'
import { hoursOk, scheduleDay, usablePlaces } from '../src/planner/ruleEngine.ts'
import { sightsCentre } from '../src/planner/service.ts'
import { commonAlias } from '../src/planner/wikidataSource.ts'
import type { Candidate, PlanInput, VisitItem } from '../src/planner/types.ts'

const kyoto: [number, number] = [35.0116, 135.7681]

function place(id: string, latlng: [number, number], typeIds: string[], extra: Partial<Candidate> = {}): Candidate {
  const cls = classify(typeIds)
  return {
    id,
    name: { zh: id, en: id },
    description: { zh: null, en: null },
    latlng,
    categories: cls.categories,
    typeIds,
    indoor: cls.indoor,
    mealOnly: cls.mealOnly,
    sitelinks: 10,
    whs: false,
    website: null,
    address: null,
    wikipedia: { zh: null, en: null },
    sourceUrl: '',
    image: null,
    visitMin: cls.visitMin,
    distanceFromCentreKm: 1,
    ...extra,
  }
}
const input = (over: Partial<PlanInput> = {}): PlanInput =>
  ({
    destination: { name: 'Kyoto', latlng: kyoto, countryCode: 'JP', radiusKm: 8 },
    startDate: '2027-01-09',
    endDate: '2027-01-12',
    travellers: 2,
    pace: 'moderate',
    preferences: [],
    keywords: [],
    budget: null,
    currency: 'JPY',
    ...over,
  }) as PlanInput

test('people, diet and walking are read from what the traveller wrote', () => {
  assert.deepEqual(peopleInText('2大1小，想去京都'), { total: 3, children: 1 })
  assert.equal(peopleInText('改成 3 个人')?.total, 3)
  assert.equal(peopleInText('两个大人带1个孩子')?.total, 3)
  assert.equal(peopleInText('去京都玩五天'), null)
  assert.equal(dietInText('我们都吃素'), 'vegetarian')
  assert.equal(dietInText('vegan please'), 'vegan')
  assert.equal(dietInText('想吃寿司'), null)
  assert.ok(lessWalkingInText('节奏轻松，不想走太多路'))
  assert.ok(!lessWalkingInText('想多走走'))
})

test('the reply lists every trip-wide change the app made, in the app’s words', () => {
  const before = { travellers: 2, cities: [{ name: 'Kyoto' }], interests: [], avoid: [], keywords: [], foodFocus: false, pace: 'moderate' } as unknown as Brief
  const after = { ...before, travellers: 3, children: 1, diet: 'vegetarian', pace: 'relaxed', lessWalking: true } as unknown as Brief
  const lines = tripWideChanges(before, after, 'zh')
  assert.ok(lines.some((l) => l.includes('3 人') && l.includes('1 名儿童')), lines.join('/'))
  assert.ok(lines.some((l) => l.includes('素食')))
  assert.ok(lines.some((l) => l.includes('轻松')))
  assert.ok(lines.some((l) => l.includes('少走路')))
  assert.deepEqual(tripWideChanges(before, before, 'zh'), [])
})

test('a vegetarian trip only suggests places tagged as serving vegetarian food', () => {
  const sushi = place('sushi', kyoto, ['Q11707'], { cuisine: ['sushi'], diet: [] } as Partial<Candidate>)
  const veg = place('veg', kyoto, ['Q11707'], { cuisine: ['japanese'], diet: ['vegetarian'] } as Partial<Candidate>)
  const vegan = place('vegan', kyoto, ['Q11707'], { diet: ['vegan'] } as Partial<Candidate>)
  assert.ok(servesDiet(veg, 'vegetarian'))
  assert.ok(servesDiet(vegan, 'vegetarian'), 'vegan food is vegetarian too')
  assert.ok(!servesDiet(sushi, 'vegetarian'))
  const ids = usablePlaces([sushi, veg, vegan], input({ diet: 'vegetarian' })).map((c) => c.id)
  assert.ok(!ids.includes('sushi') && ids.includes('veg'), ids.join(','))
})

test('less walking keeps the plan in town (no place 16 km out)', () => {
  const near = place('near', [35.02, 135.77], ['Q44539'], { distanceFromCentreKm: 1 })
  const far = place('far', [34.78, 135.4], ['Q44539'], { distanceFromCentreKm: 16 })
  const normal = usablePlaces([near, far], input()).map((c) => c.id)
  const easy = usablePlaces([near, far], input({ lessWalking: true })).map((c) => c.id)
  assert.ok(easy.includes('near') && !easy.includes('far'), easy.join(','))
  assert.ok(normal.length >= easy.length)
})

test('temples stay open on an ordinary public holiday (Coming of Age Day); museums shut only on the big days', () => {
  const temple = place('temple', kyoto, ['Q44539'])
  const museum = place('museum', kyoto, ['Q33506'])
  assert.ok(hoursOk(temple, '2027-01-11', 10 * 60, 11 * 60, true))
  assert.ok(hoursOk(museum, '2027-01-11', 10 * 60, 11 * 60, true))
  assert.ok(!hoursOk(museum, '2027-01-01', 10 * 60, 11 * 60, true))
})

test('the next place never starts the minute lunch ends: the trip there is counted', () => {
  const a = place('A', kyoto, ['Q44539'], { visitMin: 150 })
  const b = place('B', [35.035, 135.79], ['Q44539'], { visitMin: 60 })
  const r = scheduleDay([a, b], 'moderate', [], new Set(), false, '2027-01-12')
  const lunch = r.items.find((i) => i.kind === 'meal' && i.meal === 'lunch')
  const next = r.items.find((i): i is VisitItem => i.kind === 'visit' && i.candidateId === 'B')
  assert.ok(lunch && next)
  const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  if (m(next.start) > m(lunch.start)) assert.ok(m(next.start) - m(lunch.end) >= (next.travelMin ?? 0), `${lunch.end} → ${next.start} (${next.travelMin} min away)`)
})

test('a city whose map centre is the middle of an island uses the middle of its sights', () => {
  const island: [number, number] = [5.39, 100.26]
  const sights = Array.from({ length: 10 }, (_, i) => ({ mealOnly: false, sitelinks: 50 - i, latlng: [5.415 + i * 0.001, 100.335 + i * 0.001] as [number, number] }))
  const mid = sightsCentre(sights, island, 10)
  assert.ok(mid && Math.abs(mid[0] - 5.42) < 0.01 && Math.abs(mid[1] - 100.34) < 0.01, String(mid))
  assert.equal(sightsCentre(sights, [5.42, 100.34], 10), null, 'already central: unchanged')
})

test('a famous place gets the name people know it by (鹿苑寺 → 金阁寺), only when that is clear', () => {
  assert.equal(commonAlias('鹿苑寺', ['金阁寺', '金閣寺', '北山鹿苑寺']), '金阁寺')
  assert.equal(commonAlias('清水寺', ['音羽山清水寺']), null)
  assert.equal(commonAlias('某寺', ['甲乙', '丙丁寺']), null)
  assert.equal(commonAlias('慈照寺', ['银阁寺', '东山寺']), null, 'two different names: not clear')
})

test('a planner trip keeps the app’s text in the other language; the traveller’s edits drop it', () => {
  const db = testDb()
  const t = createTrip(db, { name: '京都', destinationName: '京都', startDate: '2027-01-10', endDate: '2027-01-11', travellers: 2, budget: null, currency: 'JPY' })
  const day = t.days[0]!
  const a = createActivity(db, t.id, day.id, { title: '午餐', info: '营业时间未核实。', alt: { lang: 'en', title: 'Lunch', info: 'Opening hours not verified.' } })
  updateDayNotes(db, t.id, day.id, '这几天往年的天气……', { lang: 'en', notes: 'Past weather for these days…' })
  setTripNotesAlt(db, t.id, { lang: 'en', notes: 'Made by the planner.' })
  let d = getTripDetail(db, t.id)
  assert.equal(d.days[0]!.activities[0]!.alt?.title, 'Lunch')
  assert.equal(d.days[0]!.notesAlt?.notes, 'Past weather for these days…')
  assert.equal(d.notesAlt?.notes, 'Made by the planner.')
  updateActivity(db, t.id, a.id, { title: '午餐：拉面' })
  updateDayNotes(db, t.id, day.id, '我自己的笔记')
  updateTrip(db, t.id, { notes: '我们的计划' })
  d = getTripDetail(db, t.id)
  assert.equal(d.days[0]!.activities[0]!.alt ?? null, null)
  assert.equal(d.days[0]!.notesAlt ?? null, null)
  assert.equal(d.notesAlt ?? null, null)
})

test('shortening parks the dropped days’ plans without a time; lengthening puts them back with their time', () => {
  const db = testDb()
  const t = createTrip(db, { name: '京都', destinationName: '京都', startDate: '2027-01-10', endDate: '2027-01-14', travellers: 2, budget: null, currency: 'JPY' })
  createActivity(db, t.id, t.days[2]!.id, { title: 'Day 3 temple', startTime: '09:00' })
  createActivity(db, t.id, t.days[3]!.id, { title: 'Day 4 museum', startTime: '09:00' })
  createActivity(db, t.id, t.days[4]!.id, { title: 'Day 5 market', startTime: '10:30' })
  const short = updateTrip(db, t.id, { endDate: '2027-01-12' })
  assert.equal(short.movedActivities, 2)
  const day3 = short.trip.days[2]!.activities
  assert.deepEqual(day3.map((a) => [a.title, a.startTime, a.movedFrom]), [
    ['Day 3 temple', '09:00', null],
    ['Day 4 museum', null, 3],
    ['Day 5 market', null, 4],
  ])
  const back = updateTrip(db, t.id, { endDate: '2027-01-14' })
  assert.equal(back.restoredActivities, 2)
  assert.deepEqual(back.trip.days.map((d) => d.activities.map((a) => `${a.title}@${a.startTime}`)), [[], [], ['Day 3 temple@09:00'], ['Day 4 museum@09:00'], ['Day 5 market@10:30']])
  assert.ok(back.trip.days.flatMap((d) => d.activities).every((a) => a.movedFrom === null))
})

test('a parked activity the traveller gives a time stays where it is', () => {
  const db = testDb()
  const t = createTrip(db, { name: 'x', destinationName: 'x', startDate: '2027-01-10', endDate: '2027-01-12', travellers: 1, budget: null, currency: 'JPY' })
  createActivity(db, t.id, t.days[2]!.id, { title: 'Last day', startTime: '09:00' })
  const s = updateTrip(db, t.id, { endDate: '2027-01-11' })
  const parked = s.trip.days[1]!.activities[0]!
  updateActivity(db, t.id, parked.id, { startTime: '15:00' })
  const back = updateTrip(db, t.id, { endDate: '2027-01-12' })
  assert.equal(back.restoredActivities, 0)
  assert.equal(back.trip.days[1]!.activities[0]!.startTime, '15:00')
})

test('searching a state also offers its capital city right after it (槟城 → George Town)', async () => {
  const { searchCities } = await import('../src/services/geocode.ts')
  const fetcher = {
    fetchJson: async (id: string, req: { url: string }) => {
      if (id === 'nominatim')
        return {
          data: [
            { osm_type: 'relation', osm_id: 4445131, lat: '5.39', lon: '100.26', category: 'boundary', type: 'administrative', addresstype: 'state', name: 'Penang', display_name: 'Penang, Malaysia', address: { country_code: 'my' }, extratags: { wikidata: 'Q188096' }, namedetails: { name: 'Pulau Pinang', 'name:en': 'Penang' }, importance: 0.6 },
          ],
        }
      if (id === 'wikidata' && req.url.includes('P36'))
        return { data: { results: { bindings: [{ s: { value: 'http://www.wikidata.org/entity/Q188096' }, cap: { value: 'http://www.wikidata.org/entity/Q185490' }, coord: { value: 'Point(100.3292 5.4144)' }, en: { value: 'George Town' } }] } } }
      throw new Error('offline')
    },
  } as unknown as Parameters<typeof searchCities>[0]
  const hits = await searchCities(fetcher, 'Penang', 'en', { broad: true })
  assert.deepEqual(hits.map((h) => h.name), ['Penang', 'George Town'])
  assert.equal(hits[1]!.osmType, 'wikidata')
  assert.equal(hits[1]!.osmId, 185490)
})

test('adults and children said apart are counted together (first message, no second telling)', () => {
  assert.deepEqual(peopleInText('两个大人，还有一个 5 岁的孩子，去京都'), { total: 3, children: 1 })
  assert.deepEqual(peopleInText('两个大人一个5岁小孩'), { total: 3, children: 1 })
  assert.deepEqual(peopleInText('夫妻俩带5岁孩子'), { total: 3, children: 1 })
  assert.deepEqual(peopleInText('我和老婆带两个小孩'), { total: 4, children: 2 })
  assert.equal(peopleInText('去京都五天'), null)
})

test('a vegetarian trip names no sushi, takoyaki or kushikatsu', async () => {
  const { fitsDiet, namesMeatDish } = await import('../src/assistant/tripCheck.ts')
  for (const d of ['寿司', '章鱼烧', '串炸', 'Takoyaki', '拉面']) assert.equal(fitsDiet(d, 'vegetarian'), false, d)
  for (const d of ['汤豆腐', '抹茶甜点', '京都渍物', '素食拉面']) assert.equal(fitsDiet(d, 'vegetarian'), true, d)
  assert.equal(fitsDiet('猪排饭', 'halal'), false)
  assert.equal(fitsDiet('烤鸡', 'halal'), true)
  assert.ok(namesMeatDish('晚上可以去吃寿司和章鱼烧。'))
  assert.ok(!namesMeatDish('沿着鸭川散步，再去锦市场。'), 'a river named 鸭川 is not a dish')
})

test('the trip’s place is read from the message even when the model leaves it out', async () => {
  const { placeWordsInText } = await import('../src/assistant/textRules.ts')
  assert.deepEqual(placeWordsInText('槟城3天，预算1500马币，喜欢历史和小吃'), ['槟城'])
  assert.deepEqual(placeWordsInText('想去槟城玩，三天'), ['槟城'])
  assert.deepEqual(placeWordsInText('Penang 3 days, love history'), ['Penang'])
  assert.deepEqual(placeWordsInText('a trip to Penang in January'), ['Penang'])
})
