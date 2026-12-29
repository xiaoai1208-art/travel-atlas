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

test('money, flights, pace and family size are read as written (round 4)', async () => {
  const { moneyInText, flightsInText, paceInText, relativeDayInText } = await import('../src/assistant/textRules.ts')
  assert.deepEqual(moneyInText('新加坡2天，RM3000'), { amount: 3000, currency: 'MYR' }, 'RM is ringgit, even for Singapore')
  assert.deepEqual(moneyInText('Langkawi 3 hari, 4 orang, bajet RM2000, halal'), { amount: 2000, currency: 'MYR' })
  assert.deepEqual(moneyInText('S$1,500'), { amount: 1500, currency: 'SGD' })
  assert.deepEqual(flightsInText('10:00 到、20:00 飞、含机票、从吉隆坡出发'), { arriveAt: '10:00', leaveAt: '20:00', origin: '吉隆坡', withFlights: true })
  assert.deepEqual(flightsInText('早上10点落地，晚上8点的飞机'), { arriveAt: '10:00', leaveAt: '20:00' })
  assert.equal(paceInText('看大象，慢节奏'), 'relaxed')
  assert.equal(relativeDayInText('明天出发', '2026-12-28'), '2026-12-29')
  assert.deepEqual(peopleInText('Langkawi 3 hari, 4 orang'), { total: 4, children: null })
  assert.deepEqual(peopleInText('一家四口去沙巴'), { total: 4, children: null })
  assert.equal(peopleInText('我带70岁的父亲去曼谷')?.total, 2, 'the traveller counts too')
})

test('allergies and wheelchairs are read, and allergen dishes kept out (round 4)', async () => {
  const { allergiesInText, mobilityInText } = await import('../src/assistant/textRules.ts')
  const { freeOfAllergens } = await import('../src/assistant/tripCheck.ts')
  assert.deepEqual(allergiesInText('父亲对花生严重过敏'), ['peanut'])
  assert.deepEqual(allergiesInText('I have a shellfish allergy'), ['shellfish'])
  assert.equal(mobilityInText('他坐轮椅'), 'wheelchair')
  assert.equal(mobilityInText('妈妈腿脚不好'), 'limited')
  assert.equal(freeOfAllergens('泰式炒河粉', ['peanut']), false)
  assert.equal(freeOfAllergens('可以试试沙爹。', ['peanut']), false)
  assert.equal(freeOfAllergens('海南鸡饭', ['peanut']), true)
})

test('official advisories: level 4 is found by the feed’s country name', async () => {
  const { seriousAdvisories } = await import('../src/services/advisory.ts')
  const fetcher = {
    fetchJson: async () => ({
      data: [
        { Title: 'Afghanistan - Level 4: Do Not Travel', Link: 'https://travel.state.gov/af' },
        { Title: 'Burma - Level 4: Do Not Travel', Link: 'https://travel.state.gov/mm' },
        { Title: 'Thailand - Level 1: Exercise Normal Precautions', Link: 'https://travel.state.gov/th' },
      ],
    }),
  } as unknown as Parameters<typeof seriousAdvisories>[0]
  const got = await seriousAdvisories(fetcher, ['AF', 'MM', 'TH'])
  assert.deepEqual(got.map((a) => [a.country, a.level]), [['AF', 4], ['MM', 4]])
})

test('named must-dos are put in the plan, in the city that has them (round 4)', async () => {
  const { placesForWish, wishPicks, wishesMissed } = await import('../src/planner/wishes.ts')
  const { ruleEngine } = await import('../src/planner/ruleEngine.ts')
  const { namedCandidates } = await import('../src/assistant/service.ts')
  const kk: [number, number] = [5.98, 116.07]
  const kl: [number, number] = [3.15, 101.7]
  const zooKL = place('ZooNegara', [kl[0] + 0.02, kl[1]], ['Q43501'], { sitelinks: 30, name: { zh: '国家动物园', en: 'Zoo Negara' } })
  const lokKawi = place('LokKawi', [kk[0] - 0.1, kk[1]], ['Q43501'], { sitelinks: 8, name: { zh: null, en: 'Lok Kawi Wildlife Park' } })
  const tar = place('TAR', [kk[0] + 0.03, kk[1] - 0.05], ['Q46169'], { sitelinks: 12, name: { zh: '东姑阿都拉曼海洋公园', en: 'Tunku Abdul Rahman Park' } })
  const famous = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((id, i) => place(id, [kk[0] + i * 0.004, kk[1] + 0.002 * i], ['Q33506'], { sitelinks: 60 - i, openingHours: 'Mo-Su 09:00-18:00' }))
  // Orangutans: the wildlife park of Kota Kinabalu is a better fit than the zoo of the first city.
  assert.deepEqual(wishPicks(['看红毛猩猩', '跳岛'], [[zooKL], [lokKawi, tar, ...famous]]), [[], ['LokKawi', 'TAR']])
  assert.equal(placesForWish('慢慢逛', famous), null)
  // Pinned places are scheduled even when better-known museums would fill the days.
  const inp = input({ destination: { ...input().destination, latlng: kk, countryCode: 'MY' }, startDate: '2027-03-02', endDate: '2027-03-04', boostIds: ['LokKawi', 'TAR'], wishes: ['看红毛猩猩', '跳岛'] })
  const plan = ruleEngine.plan(inp, [lokKawi, tar, ...famous], { byDate: {}, forecastUntil: null })
  const visited = plan.days.flatMap((d) => d.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => i.candidateId))
  assert.ok(visited.includes('LokKawi') && visited.includes('TAR'), visited.join(','))
  assert.deepEqual(wishesMissed(['看红毛猩猩', '跳岛', '看熊猫'], plan.days, [lokKawi, tar, ...famous]), ['看熊猫'])
  // "换成黑风洞": the named place is found among the city's places.
  const batu = place('Batu', kl, ['Q35509'], { name: { zh: '黑风洞', en: 'Batu Caves' } })
  assert.equal(namedCandidates([zooKL, batu], '黑风洞')[0]?.id, 'Batu')
  assert.equal(namedCandidates([zooKL, batu], 'batu caves')[0]?.id, 'Batu')
  assert.equal(namedCandidates([zooKL, batu], '洞')[0], undefined)
})

test('a Chinese alias keeps the kind of place (国家博物馆 is not 国家档案馆)', () => {
  assert.equal(commonAlias('国家博物馆', ['国家档案馆']), null)
  assert.equal(commonAlias('鹿苑寺', ['金阁寺']), '金阁寺')
})

test('QA round 2: no-words, named sights, which-place answers, months are not origins', async () => {
  const tr = await import('../src/assistant/textRules.ts')
  const { pickPlaceOption } = await import('../src/assistant/service.ts')
  assert.deepEqual(tr.avoidKindsInText('巴厘岛蜜月 5 天，海滩和 spa，不要寺庙'), ['temple'])
  assert.deepEqual(tr.avoidKindsInText('想看寺庙和博物馆'), [])
  assert.deepEqual(tr.avoidKindsInText('no temples please, skip museums'), ['temple', 'museum'])
  assert.deepEqual(tr.avoidPlacesInText('长沙和张家界 5 天，不要去橘子洲，想看玻璃桥'), ['橘子洲'])
  assert.deepEqual(tr.sightsInText('北京 3 天，想去长城和故宫'), ['长城', '故宫'])
  assert.deepEqual(tr.sightsInText('西安看兵马俑'), ['兵马俑'])
  assert.deepEqual(tr.sightsInText('西安 2 天，想看兵马俑'), ['兵马俑'])
  assert.deepEqual(tr.sightsInText('想去吃美食，想看海'), [])
  assert.equal(tr.flightsInText('Paris for 4 days from Feb 5').origin, undefined)
  assert.equal(tr.flightsInText('flying from Kuala Lumpur').origin, 'Kuala Lumpur')
  const opts = [
    { label: 'Georgia (the country)', name: 'Georgia', nameEn: 'Georgia', countryCode: 'GE', placeType: 'country' },
    { label: 'Georgia, United States', name: 'Georgia', nameEn: 'Georgia', countryCode: 'US', placeType: 'state' },
  ]
  assert.equal(pickPlaceOption('the country', opts)?.countryCode, 'GE')
  assert.equal(pickPlaceOption('美国的州', opts)?.countryCode, 'US')
  assert.equal(pickPlaceOption('第二个', opts)?.countryCode, 'US')
  assert.equal(pickPlaceOption('5 天，想喝酒', opts), null)
})

test('a named sight is a must-do: pinned and checked (长城, 故宫)', async () => {
  const { wishPicks, wishesMissed } = await import('../src/planner/wishes.ts')
  const bj: [number, number] = [39.9, 116.4]
  const gugong = place('Gugong', bj, ['Q33506'], { sitelinks: 120, name: { zh: '故宫博物院', en: 'Palace Museum' } })
  const badaling = place('Badaling', [40.35, 116.0], ['Q57821'], { sitelinks: 40, name: { zh: '八达岭长城', en: 'Badaling' } })
  const ming = place('Ming', [40.29, 116.24], ['Q39614'], { sitelinks: 30, name: { zh: '明定陵', en: 'Dingling' } })
  assert.deepEqual(wishPicks(['长城', '故宫'], [[ming, badaling, gugong]]), [['Badaling', 'Gugong']])
  const day = (ids: string[]) => ({ date: '2027-03-02', items: ids.map((id) => ({ kind: 'visit', candidateId: id })) }) as unknown as import('../src/planner/types.ts').PlanDay
  assert.deepEqual(wishesMissed([], [day(['Ming'])], [ming, badaling, gugong], ['长城', '故宫']), ['长城', '故宫'])
  assert.deepEqual(wishesMissed([], [day(['Ming', 'Badaling', 'Gugong'])], [ming, badaling, gugong], ['长城', '故宫']), [])
})

test('a place for one day is read from the message (第2天换成黑风洞)', async () => {
  const { dayPlaceEditsInText } = await import('../src/assistant/textRules.ts')
  assert.deepEqual(dayPlaceEditsInText('第2天换成黑风洞'), [{ day: 2, place: '黑风洞' }])
  assert.deepEqual(dayPlaceEditsInText('第三天加上双子塔吧'), [{ day: 3, place: '双子塔' }])
  assert.deepEqual(dayPlaceEditsInText('第 2 天加 2 个寺庙'), [])
  assert.deepEqual(dayPlaceEditsInText('day 2 add Batu Caves'), [{ day: 2, place: 'Batu Caves' }])
})

test('a must-do a long way out is still planned (the Terracotta Army, 35 km from Xi’an)', async () => {
  const { ruleEngine } = await import('../src/planner/ruleEngine.ts')
  const xa: [number, number] = [34.26, 108.94]
  const tc = place('TC', [34.38, 109.27], ['Q839954'], { sitelinks: 93, name: { zh: '秦始皇兵马俑', en: 'Terracotta Army' }, openingHours: 'Mo-Su 08:30-17:00' })
  const town = ['A', 'B', 'C', 'D', 'E'].map((id, i) => place(id, [xa[0] + i * 0.004, xa[1]], ['Q33506'], { sitelinks: 50 - i, openingHours: 'Mo-Su 09:00-18:00' }))
  const inp = input({ destination: { ...input().destination, latlng: xa, countryCode: 'CN' }, startDate: '2027-04-01', endDate: '2027-04-03', boostIds: ['TC'], pinIds: ['TC'], wishes: ['兵马俑'] })
  const plan = ruleEngine.plan(inp, [tc, ...town], { byDate: {}, forecastUntil: null })
  const visited = plan.days.flatMap((d) => d.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => i.candidateId))
  assert.ok(visited.includes('TC'), visited.join(','))
})

test('QA round 3: no-stairs is not a sight, JB and 青迈 are known names, records are not closures', async () => {
  const tr = await import('../src/assistant/textRules.ts')
  const { ZH_ALIASES } = await import('../src/services/geocode.ts')
  assert.deepEqual(tr.sightsInText('京都 3 天，不要爬楼梯'), [])
  assert.equal(tr.lessWalkingInText('不要爬楼梯'), true)
  assert.equal(ZH_ALIASES['JB']?.[0]?.en, 'Johor Bahru')
  assert.equal(ZH_ALIASES['青迈']?.[0]?.en, 'Chiang Mai')
  assert.equal(ZH_ALIASES['乔治敦']?.[0]?.cc, 'MY')
  const { dedupeNearby } = await import('../src/planner/wikidataSource.ts')
  const palace = place('LP', [48.8606, 2.3376], ['Q16560'], { sitelinks: 90, name: { zh: '卢浮宫', en: 'Louvre Palace' } })
  const museum = place('LM', [48.8611, 2.3364], ['Q33506'], { sitelinks: 200, name: { zh: '卢浮宫博物馆', en: 'Louvre Museum' } })
  assert.deepEqual(dedupeNearby([palace, museum]).map((c) => c.id), ['LM'])
})

test('QA round 4: landing times are not flight days; no beef; no wild wall; 华清宫 not a wish', async () => {
  const tr = await import('../src/assistant/textRules.ts')
  const { isUnsafe } = await import('../src/planner/categories.ts')
  const { freeOfAllergens } = await import('../src/assistant/tripCheck.ts')
  const { ruleEngine } = await import('../src/planner/ruleEngine.ts')
  assert.deepEqual(tr.noFoodsInText('乔治敦 3 天，不吃牛肉'), ['beef'])
  assert.equal(freeOfAllergens('推荐牛肉粿条', ['beef']), false)
  assert.equal(freeOfAllergens('逛牛车水', ['beef']), true)
  assert.equal(isUnsafe({ name: { zh: '箭扣长城', en: 'Jiankou' } }), true)
  assert.equal(isUnsafe({ name: { zh: '慕田峪长城', en: 'Mutianyu' } }), false)
  assert.deepEqual(tr.sightsInText('西安 3 天，看兵马俑，不要去华清宫'), ['兵马俑'])
  const sg: [number, number] = [1.29, 103.85]
  const town = ['A', 'B', 'C', 'D', 'E', 'F'].map((id, i) => place(id, [sg[0] + i * 0.004, sg[1]], ['Q33506'], { sitelinks: 50 - i, openingHours: 'Mo-Su 09:00-21:00' }))
  // "1月8日上午10点到，1月9日晚上8点飞机走" with the model also calling both days flight days.
  const inp = input({ destination: { ...input().destination, latlng: sg, countryCode: 'SG' }, startDate: '2027-01-08', endDate: '2027-01-09', arriveAt: '10:00', leaveAt: '20:00', flightDayFirst: true, flightDayLast: true })
  const plan = ruleEngine.plan(inp, town, { byDate: {}, forecastUntil: null })
  const per = plan.days.map((d) => d.items.filter((i) => i.kind === 'visit').length)
  assert.ok(per[0]! >= 1 && per[1]! >= 1, per.join(','))
})

test('Malay dates are dates; exact kinds of churches and mosques are known', async () => {
  const { mentionsDate } = await import('../src/assistant/service.ts')
  const { classify } = await import('../src/planner/categories.ts')
  assert.equal(mentionsDate('Langkawi 3 hari, 5 Mac 2027, 2 orang'), true)
  assert.equal(classify(['Q1454820', 'Q56242215']).known, true)
})
