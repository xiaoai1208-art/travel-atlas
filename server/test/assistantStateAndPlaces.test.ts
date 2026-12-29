import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testDb } from './helpers.ts'
import { applySaidCountries, cityScope, conversationLang, createConversation, getConversation, mergeBrief, resolveCity, sendMessage } from '../src/assistant/service.ts'
import { countriesInText, isCorrection, ownWishes, routeInText, travelDaysInText, weightedDays } from '../src/assistant/textRules.ts'
import { consistentWhy, fillByData, whyNot } from '../src/assistant/tripCheck.ts'
import { capKinds } from '../src/assistant/recommend.ts'
import { emptyBrief } from '../src/assistant/types.ts'
import type { CitySuggestion, ConversationState, Experience } from '../src/assistant/types.ts'
import { classify, servesLocalFood } from '../src/planner/categories.ts'
import { hoursOk, ruleEngine, usablePlaces } from '../src/planner/ruleEngine.ts'
import { placeExtras } from '../src/planner/service.ts'
import type { Candidate, PlanInput, Weather } from '../src/planner/types.ts'
import type { AppContext } from '../src/context.ts'

// The owner's PDF "旅行规划 AI 助手：会话状态与地名匹配问题" (2026-12-21): its test cases, one by one.

function ctxWith(fetchJson: (id: string, req: { body?: unknown; url?: string }) => unknown) {
  return {
    db: testDb(),
    env: { GROQ_API_KEY: 'gsk_test', AI_MODEL: 'test-model', OLLAMA_URL: 'http://localhost:11434' },
    fetcher: { fetchJson: async (id: string, req: { body?: unknown; url?: string }) => ({ data: await fetchJson(id, req) }), usageToday: () => ({ calls: 0, errors: 0 }) },
    landmarkJob: { yieldFor() {}, resume() {} },
  } as unknown as AppContext
}
const completion = (obj: unknown) => ({ choices: [{ message: { content: JSON.stringify(obj) } }] })
const city = (name: string, cc: string, latlng: [number, number]): CitySuggestion => ({ name, nameEn: name, displayName: name, countryCode: cc, latlng, radiusKm: 8, osmUrl: null, wikidataId: null, population: null, climate: null, reason: null })

// ---------- 问题一：会话状态 ----------

test('same conversation, new destination: Seoul first, then Australia and New Zealand — only the new ones remain', () => {
  const seoul = { ...emptyBrief(), countryCode: 'KR', countries: ['KR'], cities: [{ name: 'Seoul', countryCode: 'KR', days: 3 }], audience: 'young' as const }
  // The model gives the new countries but forgets to clear the city.
  const b = mergeBrief(seoul, { countries: ['AU', 'NZ'], months: [7, 8] })
  assert.deepEqual(b.countries, ['AU', 'NZ'])
  assert.equal(b.countryCode, 'AU')
  assert.deepEqual(b.cities, [])
  assert.deepEqual(b.months, [7, 8])
  // Even when the model keeps everything, the countries written in the message win.
  const state: ConversationState = { brief: seoul, planId: 'old-plan', suggestions: [city('Seoul', 'KR', [37.57, 126.98])], shown: ['Q1'] }
  assert.ok(applySaidCountries(state, countriesInText('七八月的澳洲和新西兰有什么推荐')))
  assert.deepEqual(state.brief.countries, ['AU', 'NZ'])
  assert.deepEqual(state.brief.cities, [])
  assert.equal(state.planId, null)
  assert.deepEqual(state.suggestions, [])
  assert.deepEqual(state.shown, [])
})

test('countries in a message: destinations only — not "中国菜", not where they fly from', () => {
  assert.deepEqual(countriesInText('七八月的澳洲和新西兰有什么推荐'), ['AU', 'NZ'])
  assert.deepEqual(countriesInText('挪威、芬兰各 7 天'), ['NO', 'FI'])
  assert.deepEqual(countriesInText('首尔附近有好吃的中国菜吗'), [])
  assert.deepEqual(countriesInText('我们从马来西亚出发去日本'), ['JP'])
  assert.deepEqual(countriesInText('London, Canada please'), ['CA'])
})

test('a new conversation does not inherit: skiing and whales the season suggests are not the traveller’s wishes', async () => {
  const ctx = ctxWith(() =>
    completion({
      brief: { countries: ['AU', 'NZ'], months: [7, 8], experiences: [{ need: '滑雪', kind: 'skiing' }, { need: '观鲸', kind: 'whales' }] },
      action: 'answer',
      reply: '7–8 月是新西兰的滑雪季，要不要把滑雪加进来？',
    }),
  )
  const c = createConversation(ctx, 'zh')
  await sendMessage(ctx, c.id, '七八月的澳洲和新西兰有什么推荐', 'zh')
  const b = getConversation(ctx, c.id).state.brief
  assert.deepEqual(b.experiences ?? [], [])
  assert.deepEqual(b.countries, ['AU', 'NZ'])
  // What they did write stays.
  assert.deepEqual(ownWishes([{ need: '观鲸', kind: 'whales' }, { need: '滑雪', kind: 'skiing' }], '想去新西兰看鲸鱼'), [{ need: '观鲸', kind: 'whales' }])
})

test('a correction is admitted first, then answered', async () => {
  let seen = ''
  const ctx = ctxWith((_id, req) => {
    seen = JSON.stringify(req.body)
    return completion({ brief: { countries: ['AU', 'NZ'] }, action: 'answer', reply: '澳洲 7–8 月是冬天……' })
  })
  const c = createConversation(ctx, 'zh')
  const after = await sendMessage(ctx, c.id, '我问的是澳洲和新西兰，你在干嘛', 'zh')
  const reply = after.messages[after.messages.length - 1]!.text
  assert.ok(reply.startsWith('抱歉，刚才答错了'), reply)
  assert.ok(seen.includes('WRONG'))
  assert.ok(isCorrection('不对，不是这个'))
  assert.ok(!isCorrection('我想去首尔玩三天'))
})

test('the conversation keeps the traveller’s language: a message of place names does not switch to English', () => {
  assert.equal(conversationLang('Helsinki → Rovaniemi → Saariselkä → Tromsø → Oslo', 'zh', ['挪威、芬兰各 7 天']), 'zh')
  assert.equal(conversationLang('Helsinki → Rovaniemi → Tromsø', 'en', []), 'en')
})

// ---------- 问题二：同名地名 ----------

test('a city is looked up in the trip’s countries: Queenstown is the New Zealand one, Sydney never the Canadian one', async () => {
  assert.equal(cityScope({ countryCode: null }, { countries: ['AU', 'NZ'], countryCode: 'AU' }), 'AU,NZ')
  assert.equal(cityScope({ countryCode: 'NZ' }, { countries: ['AU', 'NZ'], countryCode: 'AU' }), 'NZ')
  assert.equal(cityScope({ countryCode: null }, { countries: [], countryCode: null }), null)
  const urls: string[] = []
  const place = (name: string, cc: string, lat: number, lon: number, importance: number, osmId: number) => ({
    place_id: osmId, osm_type: 'relation', osm_id: osmId, lat: String(lat), lon: String(lon), category: 'place', type: 'town', addresstype: 'town',
    name, display_name: `${name}, ${cc}`, importance, address: { country_code: cc.toLowerCase() }, boundingbox: [String(lat - 0.05), String(lat + 0.05), String(lon - 0.05), String(lon + 0.05)],
  })
  const ctx = ctxWith((id, req) => {
    urls.push(req.url ?? '')
    if (id !== 'nominatim') throw new Error('offline')
    if ((req.url ?? '').includes('Queenstown')) return [place('Queenstown', 'AU', -42.08, 145.55, 0.45, 1), place('Queenstown', 'NZ', -45.03, 168.66, 0.62, 2)]
    if ((req.url ?? '').includes('Sydney')) return [place('Sydney', 'AU', -33.87, 151.21, 0.8, 3)]
    return []
  })
  const q = await resolveCity(ctx, 'Queenstown', 'AU,NZ', 'en', [])
  assert.equal(q?.countryCode, 'NZ')
  const s = await resolveCity(ctx, 'Sydney', 'AU,NZ', 'en', [])
  assert.equal(s?.countryCode, 'AU')
  assert.ok(urls.every((u) => !u.includes('nominatim') || u.includes('countrycodes=au,nz')), 'searched only in the trip’s countries')
})

// ---------- 问题三：用户输入变成约束 ----------

test('flight day and day home are read from the message; the route gives the origin and the stops in order', () => {
  assert.deepEqual(travelDaysInText('12/20 是航班日、1/3 是回国日，不算游玩天数，但要排进去', '2027-12-20', '2026-12-23'), { out: '2027-12-20', home: '2028-01-03' })
  assert.deepEqual(routeInText('路线是 吉隆坡 → 赫尔辛基 → 罗瓦涅米 → 萨里塞尔卡 → 罗瓦涅米 → 特罗姆瑟 → 奥斯陆 → 吉隆坡'), {
    origin: '吉隆坡',
    stops: ['赫尔辛基', '罗瓦涅米', '萨里塞尔卡', '特罗姆瑟', '奥斯陆'],
  })
})

test('nights follow the wishes: the city for whales, sea fishing and the aurora gets the most, a connecting city the fewest', () => {
  const wishes: Experience[] = [
    { need: '圣诞氛围', kind: 'christmas' },
    { need: '驯鹿', kind: 'reindeer' },
    { need: '滑雪', kind: 'skiing' },
    { need: '观鲸', kind: 'whales' },
    { need: '海钓', kind: 'fishing' },
    { need: '极光', kind: 'aurora', top: true },
  ]
  // Helsinki (connects), Rovaniemi (Christmas, reindeer), Saariselkä (skiing), Tromsø (whales, fishing, aurora), Oslo (connects)
  const d = weightedDays(13, [[], [0, 1], [2], [3, 4, 5], []], wishes, [null, null, null, null, null])
  assert.equal(d.reduce((a, b) => a + b, 0), 13)
  assert.ok(d[3]! > d[0]! && d[3]! > d[4]!, `Tromsø ${d[3]} vs Helsinki ${d[0]}, Oslo ${d[4]}`)
  assert.ok(d[3]! >= Math.max(...d))
})

const rovaniemi: [number, number] = [66.5, 25.73]
function place(id: string, latlng: [number, number], typeIds: string[], sitelinks = 20, extra: Partial<Candidate> = {}): Candidate {
  const cls = classify(typeIds)
  return {
    id, name: { zh: `地点${id}`, en: `Place ${id}` }, description: { zh: null, en: null }, latlng, categories: cls.categories, typeIds, indoor: cls.indoor, mealOnly: cls.mealOnly,
    sitelinks, whs: false, website: null, address: null, wikipedia: { zh: null, en: null }, sourceUrl: '', image: null, visitMin: cls.visitMin, distanceFromCentreKm: 1, ...extra,
  }
}
const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  destination: { name: '赫尔辛基', displayName: '赫尔辛基, 芬兰', countryCode: 'FI', latlng: [60.17, 24.94], radiusKm: 8, osmUrl: null, wikidataId: null },
  startDate: '2027-12-20',
  endDate: '2027-12-23',
  travellers: 3,
  budget: null,
  currency: 'MYR',
  preferences: [],
  keywords: [],
  pace: 'moderate',
  ...over,
})
const winter: Weather = { byDate: {}, forecastUntil: null, climateMaxC: -3 }

test('the flight-out day and the day home hold only the journey', () => {
  const h: [number, number] = [60.17, 24.94]
  const cands = ['A', 'B', 'C', 'D', 'E', 'F'].map((id, i) => place(id, [h[0] + i * 0.003, h[1] + i * 0.002], ['Q33506'], 30, { openingHours: 'Mo-Su 09:00-20:00' }))
  const plan = ruleEngine.plan(input({ flightDayFirst: true, flightDayLast: true, origin: '吉隆坡' }), cands, winter)
  const first = plan.days[0]!
  const last = plan.days[plan.days.length - 1]!
  assert.deepEqual(first.items.map((i) => i.kind), ['transfer'])
  assert.equal((first.items[0] as { flightDay?: boolean }).flightDay, true)
  assert.deepEqual(last.items.map((i) => i.kind), ['transfer'])
  assert.ok(plan.days.slice(1, -1).some((d) => d.items.some((i) => i.kind === 'visit')), 'the days between are planned')
})

// ---------- 问题四：检查结果约束排程 ----------

test('public holidays: museums and shops without known hours are not planned', () => {
  const museum = place('M', rovaniemi, ['Q33506'], 30)
  assert.equal(hoursOk(museum, '2027-12-25', 11 * 60, 12 * 60, true), false)
  assert.equal(hoursOk(museum, '2027-12-27', 11 * 60, 12 * 60, false), true)
  assert.equal(hoursOk(place('M2', rovaniemi, ['Q33506'], 30, { openingHours: 'Mo-Su 10:00-18:00' }), '2027-12-25', 11 * 60, 12 * 60, true), true)
})

test('no aurora evening on a day of moving on or a flight-only day', () => {
  const dates = ['2027-12-26', '2027-12-27', '2027-12-28', '2027-12-29']
  const plan = {
    days: dates.map((date, i) => ({ date, segment: 1, items: i === 0 ? [] : [], ...(i === 0 ? { transfer: { fromName: 'A', toName: 'B', mode: 'flight', minutes: 0, km: 500, source: 'estimated' } } : {}) })),
  } as unknown as Parameters<typeof placeExtras>[1]
  placeExtras({ auroraSegments: [1] }, plan)
  assert.deepEqual((plan.days as Array<{ aurora?: boolean }>).map((d) => !!d.aurora), [false, true, true, false])
})

test('winter: no closed amusement park or garden under snow (Santa Claus Village stays); no hotels or stations as sights', () => {
  const cands = [
    place('LINNANMAKI', [60.19, 24.94], ['Q194195'], 30),
    { ...place('SANTA', [60.18, 24.96], ['Q194195'], 40), name: { zh: '圣诞老人村', en: 'Santa Claus Village' } },
    place('GARDEN', [60.18, 24.95], ['Q167346'], 12),
    { ...place('TORNI', [60.17, 24.94], ['Q27686'], 25), name: { zh: '托尔尼酒店', en: 'Hotel Torni' } },
    { ...place('STATION', [60.17, 24.94], ['Q55488'], 45), name: { zh: '赫尔辛基中央车站', en: 'Helsinki Central Station' } },
    place('MUSEUM', [60.17, 24.95], ['Q33506'], 30),
  ]
  const ok = new Set(usablePlaces(cands, input(), { cold: true, dark: false }).map((c) => c.id))
  assert.ok(!ok.has('LINNANMAKI') && !ok.has('GARDEN') && !ok.has('TORNI') && !ok.has('STATION'))
  assert.ok(ok.has('SANTA') && ok.has('MUSEUM'))
})

test('the data places reindeer, whales and sea fishing on the route; skiing and other wishes say why not, specifically', () => {
  const wishes: Experience[] = [
    { need: '驯鹿', kind: 'reindeer' },
    { need: '观鲸', kind: 'whales' },
    { need: '海钓', kind: 'fishing' },
  ]
  const route = [city('Helsinki', 'FI', [60.17, 24.94]), city('Rovaniemi', 'FI', [66.5, 25.73]), city('Saariselkä', 'FI', [68.42, 27.41]), city('Tromsø', 'NO', [69.65, 18.96]), city('Oslo', 'NO', [59.91, 10.75])]
  const covers: number[][] = [[1], [], [], [], [0]]
  fillByData(wishes, route, covers)
  assert.deepEqual([covers[0], covers[1], covers[2], covers[4]], [[], [0], [0], []])
  assert.ok(covers[3]!.includes(0) && covers[3]!.includes(1) && covers[3]!.includes(2))
  assert.ok(!covers[0]!.includes(1), 'Helsinki does not cover whales')
  assert.match(whyNot({ need: '圣诞氛围', kind: 'christmas' }, route, ['2027-11-01'], 'zh'), /12 月 24–25/)
  assert.match(whyNot({ need: '观鲸', kind: 'whales' }, route.slice(0, 2), [], 'zh'), /港/)
})

test('a base’s sentence never promises a wish it does not cover', () => {
  const wishes: Experience[] = [{ need: '观鲸', kind: 'whales' }, { need: '滑雪', kind: 'skiing' }, { need: '海钓', kind: 'fishing' }]
  assert.equal(consistentWhy('观鲸、滑雪和海钓都在这里', [0, 2], wishes, 'zh'), '这里安排：观鲸、海钓。')
  assert.equal(consistentWhy('出海观鲸和海钓的港口', [0, 2], wishes, 'zh'), '出海观鲸和海钓的港口')
})

// ---------- 问题五：景点、餐厅、交通 ----------

test('cheap local food: Phở, burgers and pizza in Helsinki do not count; Finnish and seafood places do', () => {
  const r = (en: string, cuisine?: string[]) => ({ name: { zh: null, en }, ...(cuisine ? { cuisine } : {}) })
  assert.equal(servesLocalFood(r('Phở Việt'), 'FI'), false)
  assert.equal(servesLocalFood(r('BurgerMan'), 'FI'), false)
  assert.equal(servesLocalFood(r('Ravintola X', ['pizza']), 'FI'), false)
  assert.equal(servesLocalFood(r('Ravintola Y', ['finnish']), 'FI'), true)
  assert.equal(servesLocalFood(r('Fish market', ['seafood']), 'NO'), true)
  assert.equal(servesLocalFood(r('Sushi Bar', ['sushi']), 'JP'), true)
  const food = [place('PHO', [60.17, 24.94], ['Q11707'], 0), place('LOCAL', [60.17, 24.94], ['Q11707'], 0, { cuisine: ['finnish'] })]
  food[0]!.name = { zh: null, en: 'Phở Việt' }
  const kept = usablePlaces(food, input({ preferences: ['food'] })).map((c) => c.id)
  assert.deepEqual(kept, ['LOCAL'])
})

test('Tromsø: at most two churches', () => {
  const t: [number, number] = [69.65, 18.96]
  const names = ['Arctic Cathedral', 'Cathedral of Our Lady', 'Elverhøy Church', 'Grønnåsen Church', 'Kvaløy Church', 'Kroken Church']
  const cands = names.map((n, i) => ({ ...place(`C${i}`, [t[0] + i * 0.002, t[1]], ['Q16970'], 30 - i), name: { zh: null, en: n } }))
  const usable = usablePlaces(cands, input({ destination: { ...input().destination, latlng: t, countryCode: 'NO' }, startDate: '2027-12-27', endDate: '2027-12-30' }))
  assert.equal(usable.length, 2)
  // The places card too: never four palaces in a row.
  const palaces = [1, 2, 3, 4].map((i) => place(`P${i}`, [37.57, 126.98], ['Q16560'], 40 - i))
  const byId = new Map(palaces.map((p) => [p.id, p]))
  assert.equal(capKinds(palaces.map((p) => ({ id: p.id })), byId, 2).length, 2)
})

// ---------- 第二轮测试的问题 ----------

test('the meals finally shown follow the local-food rule too (not pizza, pho or teppanyaki in Helsinki)', () => {
  const h: [number, number] = [60.17, 24.94]
  const sights = ['A', 'B', 'C'].map((id, i) => place(id, [h[0] + i * 0.002, h[1]], ['Q33506'], 30, { openingHours: 'Mo-Su 09:00-20:00' }))
  const meal = (id: string, en: string, cuisine: string[]) => ({ ...place(id, [h[0] + 0.001, h[1] + 0.001], ['Q11707'], 0, { cuisine, openingHours: 'Mo-Su 10:00-22:00' }), name: { zh: null, en } })
  const food = [meal('PIZZA', 'Pizzeria Via Tribunali', ['pizza']), meal('PHO', 'Pho Viet', ['vietnamese']), meal('LOHI', 'Lohikeittobaari', ['finnish'])]
  const inp = input({ preferences: ['food'], startDate: '2027-12-21', endDate: '2027-12-22' })
  const plan = ruleEngine.plan(inp, [...sights, ...food], winter)
  const redone = ruleEngine.reschedule(inp, [...sights, ...food], plan, plan.days.map((d) => d.items.filter((i) => i.kind === 'visit').map((v) => (v as { candidateId: string }).candidateId)))
  const meals = redone.days.flatMap((d) => d.items.filter((i) => i.kind === 'meal').map((m) => (m as { suggestionId: string | null }).suggestionId))
  assert.ok(!meals.includes('PIZZA') && !meals.includes('PHO'), JSON.stringify(meals))
  assert.ok(meals.includes('LOHI'), 'the Finnish place is still offered')
})

test('"极光优先级最高" is the wish "极光", marked top', () => {
  assert.deepEqual(ownWishes([{ need: '极光优先级最高', kind: 'aurora' }], '极光优先级最高'), [{ need: '极光', kind: 'aurora', top: true }])
})

test('Portland, Maine: the state goes into the search', async () => {
  const urls: string[] = []
  const ctx = ctxWith((id, req) => {
    urls.push(req.url ?? '')
    if (id !== 'nominatim') throw new Error('offline')
    return (req.url ?? '').includes('Maine')
      ? [{ place_id: 1, osm_type: 'relation', osm_id: 1, lat: '43.66', lon: '-70.26', category: 'place', type: 'city', addresstype: 'city', name: 'Portland', display_name: 'Portland, Cumberland County, Maine, United States', importance: 0.6, address: { country_code: 'us' }, boundingbox: ['43.6', '43.7', '-70.3', '-70.2'] }]
      : []
  })
  const c = await resolveCity(ctx, 'Portland, Maine', 'US', 'en', [])
  assert.ok(c?.displayName.includes('Maine'))
  assert.ok(urls.some((u) => u.includes('Portland%2C%20Maine') || u.includes('Portland,%20Maine') || u.includes('Portland%2C+Maine')))
})

// ---------- 第三轮 QA：说去“槟城”，规划成了马六甲 ----------

const penangState = {
  place_id: 1, osm_type: 'relation', osm_id: 4445131, lat: '5.39', lon: '100.26', category: 'boundary', type: 'administrative', addresstype: 'state',
  // Nominatim answers in the asked language (accept-language zh): the state's name is 槟城.
  name: '槟城', display_name: '槟城, 马来西亚', address: { country_code: 'my' }, extratags: { wikidata: 'Q188096' }, namedetails: { 'name:en': 'Penang', 'name:zh': '槟城' }, importance: 0.6,
}
function penangCtx(llm: unknown) {
  return ctxWith((id, req) => {
    const url = req.url ?? ''
    if (id === 'nominatim') return url.includes('featureType=settlement') ? [] : [penangState]
    if (id === 'wikidata' && url.includes('P36'))
      return { results: { bindings: [{ s: { value: 'http://www.wikidata.org/entity/Q188096' }, cap: { value: 'http://www.wikidata.org/entity/Q185490' }, coord: { value: 'Point(100.3292 5.4144)' }, en: { value: 'George Town' }, zh: { value: '乔治市' } }] } }
    if (id === 'wikidata') return { results: { bindings: [] } }
    if (id === 'wikipedia') return { query: {} }
    if (id === 'nominatim' || id === 'geoapify' || id === 'open-meteo') throw new Error('offline')
    return llm
  })
}

test('“槟城” (a state) resolves to its capital George Town, never another city', async () => {
  const ctx = penangCtx(null)
  const c = await resolveCity(ctx, '槟城', 'MY', 'zh', [])
  assert.equal(c?.nameEn, 'George Town')
  assert.ok(Math.abs(c!.latlng[0] - 5.41) < 0.02)
})

test('a place the traveller wrote that the model left out of the cities is used — or asked about, never swapped', async () => {
  const ctx = penangCtx(completion({ brief: { countries: ['MY'], countryCode: 'MY', cities: [] }, places_said: ['槟城'], action: 'suggest_cities', reply: '' }))
  const conv = createConversation(ctx, 'zh')
  await sendMessage(ctx, conv.id, '槟城3天，喜欢美食和老街', 'zh')
  const b = getConversation(ctx, conv.id).state.brief
  assert.deepEqual(b.cities.map((x) => x.name), ['George Town'])

  const lost = ctxWith((id) => {
    if (id === 'nominatim') return []
    if (id === 'wikidata') return { results: { bindings: [] } }
    if (id === 'wikipedia') return { query: {} }
    return completion({ brief: { countries: ['MY'], countryCode: 'MY', cities: [] }, places_said: ['槟呈'], action: 'plan', reply: '' })
  })
  const c2 = createConversation(lost, 'zh')
  const after = await sendMessage(lost, c2.id, '槟呈3天', 'zh')
  const last = after.messages[after.messages.length - 1]!
  assert.match(last.text, /没有在地图数据里找到「槟呈」/)
  assert.equal(getConversation(lost, c2.id).state.planId ?? null, null)
})

test('“槟城” is kept even when the model lists no place at all', async () => {
  const ctx = penangCtx(completion({ brief: { countries: ['MY'], countryCode: 'MY', cities: [] }, action: 'suggest_cities', reply: '' }))
  const conv = createConversation(ctx, 'zh')
  await sendMessage(ctx, conv.id, '槟城3天，预算1500马币，喜欢历史和小吃', 'zh')
  assert.deepEqual(getConversation(ctx, conv.id).state.brief.cities.map((x) => x.name), ['George Town'])
})

// ---------- 第四轮 QA：中文地名 ----------

test('“巴厘岛” is Bali (Wikidata’s Chinese name), not a village OpenStreetMap finds; junk names find nothing', async () => {
  const ctx = ctxWith((id, req) => {
    const url = req.url ?? ''
    if (id === 'nominatim') return [{ place_id: 9, osm_type: 'node', osm_id: 1, lat: '52.1', lon: '45.2', category: 'place', type: 'village', addresstype: 'village', name: '巴利', display_name: '巴利, 俄罗斯', address: { country_code: 'ru' }, extratags: {}, namedetails: {}, importance: 0.2 }]
    if (id === 'wikidata' && url.includes('wbsearchentities')) return url.includes(encodeURIComponent('巴厘岛')) ? { search: [{ id: 'Q3940', label: '巴厘岛', match: { type: 'label', text: '巴厘岛' } }] } : { search: [] }
    if (id === 'wikidata' && url.includes('P625'))
      return { results: { bindings: [{ i: { value: 'http://www.wikidata.org/entity/Q3940' }, coord: { value: 'Point(115.1 -8.4)' }, cc: { value: 'ID' }, type: { value: 'http://www.wikidata.org/entity/Q23442' }, links: { value: '180' }, en: { value: 'Bali' }, zh: { value: '巴厘岛' }, area: { value: '5780' }, place: { value: 'true' } }] } }
    if (id === 'wikidata') return { results: { bindings: [] } }
    if (id === 'wikipedia') return { query: {} }
    throw new Error('offline')
  })
  const bali = await resolveCity(ctx, '巴厘岛', null, 'zh', [])
  assert.equal(bali?.countryCode, 'ID')
  assert.equal(bali?.nameEn, 'Bali')
  assert.equal(await resolveCity(ctx, 'Asia/Tokyo timezone', 'JP', 'zh', []), null)
  assert.equal(await resolveCity(ctx, '玻璃桥', 'CN', 'zh', []), null, 'a name the map does not have exactly is not swapped for another place')
})

test('a place the traveller rejects is not where the trip goes', async () => {
  const { placeWordsInText } = await import('../src/assistant/textRules.ts')
  assert.deepEqual(placeWordsInText('长沙3天，不要去橘子洲，想看玻璃桥'), ['长沙'])
})

// ---------- QA 第 2 轮回归：大城市排在同名小地方前面 ----------

test('big cities come before same-named small places (巴黎 is in France, 上海 is not 上海县, 新加坡 is not the expo)', async () => {
  const { searchCities } = await import('../src/services/geocode.ts')
  const wd = (q: string, cc: string, links: number, zh: string, en: string, place = true) => ({ i: { value: `http://www.wikidata.org/entity/${q}` }, coord: { value: 'Point(2.35 48.85)' }, cc: { value: cc }, links: { value: String(links) }, zh: { value: zh }, en: { value: en }, place: { value: place ? 'true' : 'false' } })
  const cases: Record<string, { osm: unknown[]; search: unknown[]; rows: unknown[]; want: string }> = {
    巴黎: {
      osm: [{ osm_type: 'relation', osm_id: 7444, lat: '48.85', lon: '2.35', category: 'boundary', type: 'administrative', addresstype: 'city', name: '巴黎', display_name: '巴黎, 法兰西岛大区, 法国', address: { country_code: 'fr' }, extratags: { wikidata: 'Q90' }, importance: 0.88 }],
      search: [{ id: 'Q90', label: '巴黎', match: { type: 'label', text: '巴黎' } }, { id: 'Q3181341', label: '帕里斯', match: { type: 'label', text: '巴黎' } }],
      rows: [wd('Q90', 'FR', 300, '巴黎', 'Paris'), wd('Q3181341', 'US', 60, '巴黎', 'Paris')],
      want: 'FR',
    },
    上海: {
      osm: [{ osm_type: 'relation', osm_id: 913067, lat: '31.2', lon: '121.4', category: 'boundary', type: 'administrative', addresstype: 'state', name: '上海市', display_name: '上海市, 中国', address: { country_code: 'cn' }, extratags: { wikidata: 'Q8686' }, importance: 0.8 }],
      search: [{ id: 'Q8686', label: '上海市', match: { type: 'label', text: '上海市' } }, { id: 'Q11359590', label: '上海县', match: { type: 'label', text: '上海县' } }],
      rows: [wd('Q8686', 'CN', 280, '上海市', 'Shanghai'), wd('Q11359590', 'CN', 7, '上海县', 'Shanghai County')],
      want: 'Q8686',
    },
    新加坡: {
      osm: [{ osm_type: 'relation', osm_id: 536780, lat: '1.35', lon: '103.8', category: 'boundary', type: 'administrative', addresstype: 'country', name: '新加坡', display_name: '新加坡', address: { country_code: 'sg' }, extratags: { wikidata: 'Q334' }, importance: 0.85 }],
      search: [{ id: 'Q7522965', label: '新加坡', match: { type: 'label', text: '新加坡' } }],
      rows: [wd('Q7522965', 'SG', 7, '新加坡博览中心', 'Singapore Expo', false)],
      want: 'Q334',
    },
  }
  for (const [q, c] of Object.entries(cases)) {
    const ctx = ctxWith((id, req) => {
      const url = req.url ?? ''
      if (id === 'nominatim') return c.osm
      if (id === 'wikidata' && url.includes('wbsearchentities')) return { search: c.search }
      if (id === 'wikidata' && url.includes('P625')) return { results: { bindings: c.rows } }
      if (id === 'wikidata' && url.includes('sitelinks')) return { results: { bindings: [{ i: { value: 'http://www.wikidata.org/entity/Q334' }, links: { value: '300' } }] } }
      if (id === 'wikidata') return { results: { bindings: [] } }
      if (id === 'wikipedia') return { query: {} }
      throw new Error('offline')
    })
    const top = (await searchCities(ctx.fetcher, q, 'zh'))[0]
    assert.ok(top && (top.countryCode === c.want || top.wikidataId === c.want), `${q}: ${JSON.stringify(top)}`)
  }
})
