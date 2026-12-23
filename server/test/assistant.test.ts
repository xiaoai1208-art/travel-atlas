import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testDb } from './helpers.ts'
import { createConversation, getConversation, getProgress, mergeBrief, nextFollowUp, sendMessage } from '../src/assistant/service.ts'
import { emptyBrief } from '../src/assistant/types.ts'
import type { FollowUp } from '../src/assistant/types.ts'
import { ProviderError } from '../src/lib/errors.ts'
import type { AppContext } from '../src/context.ts'

function ctxWith(fetchJson: (id: string, req: { body?: unknown }) => unknown, key = 'gsk_test') {
  const db = testDb()
  return {
    db,
    env: { GROQ_API_KEY: key, AI_MODEL: 'test-model', OLLAMA_URL: 'http://localhost:11434' },
    fetcher: { fetchJson: async (id: string, req: { body?: unknown }) => ({ data: await fetchJson(id, req) }), usageToday: () => ({ calls: 0, errors: 0 }) },
    landmarkJob: { yieldFor() {}, resume() {} },
  } as unknown as AppContext
}

const completion = (obj: unknown) => ({ choices: [{ message: { content: JSON.stringify(obj) } }] })

test('brief merge keeps valid values and derives the end date', () => {
  const b = mergeBrief(emptyBrief(), {
    countryCode: 'jp',
    startDate: '2027-01-10',
    days: 5,
    travellers: 2,
    interests: ['food', 'nonsense' as never],
    popularity: 'offbeat',
    climate: 'cooler',
    currency: 'xx' as never,
  })
  assert.equal(b.countryCode, 'JP')
  assert.equal(b.endDate, '2027-01-14')
  assert.equal(b.days, 5)
  assert.deepEqual(b.interests, ['food'])
  assert.equal(b.currency, null)
  // unknown country codes are ignored, earlier values kept
  assert.equal(mergeBrief(b, { countryCode: 'ZZ' }).countryCode, 'JP')
  // changing the end date recomputes the length
  assert.equal(mergeBrief(b, { endDate: '2027-01-11' }).days, 2)
})

test('an "ask" turn stores the brief and the reply; the key never appears in the request body', async () => {
  let sent: unknown = null
  const ctx = ctxWith((id, req) => {
    assert.equal(id, 'groq')
    sent = req.body
    return completion({ brief: { days: 4, interests: ['food'], foodFocus: true }, action: 'ask', reply: '想去哪个国家？' })
  })
  const c = createConversation(ctx, 'zh')
  assert.equal(c.messages.length, 1)
  const after = await sendMessage(ctx, c.id, '我想出去玩4天，想吃特色美食', 'zh')
  assert.equal(after.messages.length, 3)
  assert.equal(after.messages[2].text, '想去哪个国家？')
  assert.equal(after.state.brief.days, 4)
  assert.equal(after.state.brief.foodFocus, true)
  assert.equal(after.title, '我想出去玩4天，想吃特色美食')
  assert.ok(!JSON.stringify(sent).includes('gsk_test'))
  assert.equal(getConversation(ctx, c.id).messages.length, 3)
})

test('progress is reported while a reply is being made and cleared once it is stored', async () => {
  let id = ''
  let seen: string | null = null
  const ctx = ctxWith(() => {
    seen = getProgress(id)?.stage ?? null
    return completion({ brief: {}, action: 'ask', reply: '去哪里？' })
  })
  const c = createConversation(ctx, 'zh')
  id = c.id
  assert.equal(getProgress(id), null)
  await sendMessage(ctx, c.id, '想去旅行', 'zh')
  assert.equal(seen, 'understand')
  assert.equal(getProgress(id), null)
})

test('rate limits and a missing key give clear messages instead of failing the request', async () => {
  const limited = ctxWith(() => {
    throw new ProviderError('groq', 'rate_limited', 'HTTP 429')
  })
  const c1 = createConversation(limited, 'zh')
  const r1 = await sendMessage(limited, c1.id, '你好', 'zh')
  assert.equal(r1.messages.at(-1)!.error, true)
  assert.match(r1.messages.at(-1)!.text, /请等/)

  const noKey = ctxWith(() => ({}), '')
  ;(noKey.env as { GROQ_API_KEY?: string }).GROQ_API_KEY = undefined
  const c2 = createConversation(noKey, 'en')
  const r2 = await sendMessage(noKey, c2.id, 'hi', 'en')
  assert.match(r2.messages.at(-1)!.text, /GEMINI_API_KEY/)
})

test('model output that is not valid JSON is reported, not crashed on', async () => {
  const ctx = ctxWith(() => ({ choices: [{ message: { content: 'sorry I cannot' } }] }))
  const c = createConversation(ctx, 'en')
  const r = await sendMessage(ctx, c.id, 'plan Japan', 'en')
  assert.equal(r.messages.at(-1)!.error, true)
})

test('AI service choice: Gemini key first, then Groq, or Ollama when asked', async () => {
  const { aiTarget } = await import('../src/assistant/llm.ts')
  const base = { OLLAMA_URL: 'http://localhost:11434' } as never
  assert.equal(aiTarget(base), null)
  assert.equal(aiTarget({ ...(base as object), GROQ_API_KEY: 'g' } as never)!.provider, 'groq')
  const gem = aiTarget({ ...(base as object), GROQ_API_KEY: 'g', GEMINI_API_KEY: 'x' } as never)!
  assert.equal(gem.provider, 'gemini')
  assert.equal(gem.model, 'gemini-3.5-flash-lite')
  assert.equal(gem.jsonMode, false)
  const local = aiTarget({ ...(base as object), AI_PROVIDER: 'ollama', AI_MODEL: 'qwen3:14b' } as never)!
  assert.equal(local.url, 'http://localhost:11434/v1/chat/completions')
  assert.equal(local.keyed, false)
  assert.equal(local.model, 'qwen3:14b')
})

test('an overloaded model falls back to the next free model', async () => {
  const tried: string[] = []
  const ctx = ctxWith((_id, req) => {
    const model = (req.body as { model: string }).model
    tried.push(model)
    if (model === 'gemini-3.5-flash-lite') throw new ProviderError('gemini', 'timeout', 'Google Gemini timed out.')
    return completion({ brief: {}, action: 'answer', reply: 'ok' })
  })
  ;(ctx.env as Record<string, unknown>).GEMINI_API_KEY = 'x'
  ;(ctx.env as Record<string, unknown>).AI_MODEL = undefined
  const c = createConversation(ctx, 'zh')
  const r = await sendMessage(ctx, c.id, '你好', 'zh')
  assert.deepEqual(tried, ['gemini-3.5-flash-lite', 'gemini-3.6-flash'])
  assert.equal(r.messages.at(-1)!.text, 'ok')

  const allBusy = ctxWith(() => {
    throw new ProviderError('gemini', 'upstream_error', 'Google Gemini responded with HTTP 503. high demand')
  })
  ;(allBusy.env as Record<string, unknown>).GEMINI_API_KEY = 'x'
  const c2 = createConversation(allBusy, 'zh')
  const r2 = await sendMessage(allBusy, c2.id, '你好', 'zh')
  assert.match(r2.messages.at(-1)!.text, /太忙/)
})

test('a start date is only kept when the traveller said something about when', async () => {
  const { mentionsDate } = await import('../src/assistant/service.ts')
  assert.equal(mentionsDate('槟城3天，预算1500马币，喜欢历史和小吃'), false)
  assert.equal(mentionsDate('I want 5 days in Japan with 2 people'), false)
  assert.equal(mentionsDate('12月20日去日本玩6天'), true)
  assert.equal(mentionsDate('下周末去槟城'), true)
  assert.equal(mentionsDate('明天出发'), true)
  assert.equal(mentionsDate('Seoul in January'), true)
  assert.equal(mentionsDate('from 2027-03-04'), true)
})

test('a trip can cross borders: every city keeps its own country and length', async () => {
  const { toStops, pickStops, splitDays, totalBudget } = await import('../src/assistant/service.ts')
  // Plain names from older conversations and the model's objects both work; unknown countries are dropped.
  assert.deepEqual(toStops(['Tokyo', { name: 'Seoul', country: 'kr', days: 3 }, { name: 'X', country: 'ZZ', days: 0 }]), [
    { name: 'Tokyo', countryCode: null, days: null },
    { name: 'Seoul', countryCode: 'KR', days: 3 },
    { name: 'X', countryCode: null, days: null },
  ])
  // Tokyo 7 days, then Seoul 3: a brief that said 7 days in all grows to 10.
  const b = mergeBrief(emptyBrief(), {
    countryCode: 'JP',
    startDate: '2027-07-01',
    days: 7,
    cities: [{ name: 'Tokyo', country: 'JP', days: 7 }, { name: 'Seoul', country: 'KR', days: 3 }] as never,
  })
  assert.equal(b.days, 10)
  assert.equal(b.endDate, '2027-07-10')
  assert.deepEqual(b.cities.map((c) => c.countryCode), ['JP', 'KR'])
  // The model's pick for a turn never drops a city the traveller asked for.
  const tokyoOnly = pickStops(b.cities, toStops([{ name: 'Tokyo', country: 'JP' }]))
  assert.deepEqual(tokyoOnly.map((c) => c.name), ['Tokyo', 'Seoul'])
  // …but may reorder them, keeping the lengths the traveller gave.
  assert.deepEqual(pickStops(b.cities, toStops(['Seoul', 'Tokyo'])), [
    { name: 'Seoul', countryCode: 'KR', days: 3 },
    { name: 'Tokyo', countryCode: 'JP', days: 7 },
  ])
  // Days: what was asked, the rest shared out; never below one day a city.
  assert.deepEqual(splitDays(10, [7, 3]), [7, 3])
  assert.deepEqual(splitDays(10, [7, null]), [7, 3])
  assert.deepEqual(splitDays(9, [7, 3]), [7, 2])
  assert.deepEqual(splitDays(7, [null, null]), [4, 3])
  assert.deepEqual(splitDays(3, [5, null, null]), [1, 1, 1])
  assert.deepEqual(splitDays(12, [7, 3]), [7, 5])
  // 6000 each for 2 people is 12000 in all; an amount for everyone stays as it is.
  assert.equal(totalBudget({ budget: 6000, budgetBasis: 'per_person', travellers: 2 }), 12000)
  assert.equal(totalBudget({ budget: 6000, budgetBasis: 'total', travellers: 2 }), 6000)
  assert.equal(totalBudget({ budget: 6000, budgetBasis: null, travellers: 2 }), 6000)
})

test('when planning fails, the reply does not also promise a plan', async () => {
  const ctx = ctxWith((id) => {
    if (id !== 'groq') return []
    return completion({
      brief: { countryCode: 'JP', startDate: '2027-07-01', days: 3, cities: [{ name: 'Atlantis', country: 'JP', days: 3 }], pace: 'moderate' },
      action: 'plan',
      reply: '好的，正在为您生成详细计划！',
    })
  })
  const c = createConversation(ctx, 'zh')
  const after = await sendMessage(ctx, c.id, '2027年7月1日去亚特兰蒂斯玩3天', 'zh')
  const text = after.messages.at(-1)!.text
  assert.match(text, /没有在地图数据里找到「Atlantis」/)
  assert.doesNotMatch(text, /正在为您生成/)
})

test('give first, ask later: one question after the results, never the same one twice', async () => {
  // A destination is known but the model only asks: the app recommends instead of sending back questions.
  const ctx = ctxWith((id) => (id === 'groq' ? completion({ brief: { countryCode: 'JP' }, action: 'ask', reply: '几月出发？待几天？从哪里出发？什么节奏？' }) : []))
  const c = createConversation(ctx, 'zh')
  const first = await sendMessage(ctx, c.id, '日本有什么好玩的', 'zh')
  assert.doesNotMatch(first.messages.at(-1)!.text, /什么节奏/)
  assert.deepEqual(first.state.asked, ['dates'])
  const second = await sendMessage(ctx, c.id, '你先推荐', 'zh')
  assert.doesNotMatch(second.messages.at(-1)!.text, /哪天出发/)
  // The order of questions after a plan, each asked once.
  const b = mergeBrief(emptyBrief(), { countryCode: 'NO', budget: 12000, budgetBasis: 'per_person', startDate: '2027-12-20', days: 14 })
  const asked = new Set<FollowUp>()
  const seq: Array<FollowUp | null> = []
  for (let i = 0; i < 4; i++) {
    const k = nextFollowUp('plan', b, asked, { pastYear: i === 0, datesAssumed: false })
    seq.push(k)
    if (k) asked.add(k)
  }
  assert.deepEqual(seq, ['year', 'flights_in_budget', 'flights', 'pace'])
  assert.equal(nextFollowUp('plan', b, asked, { pastYear: true, datesAssumed: true }), 'dates')
  assert.equal(nextFollowUp('answer', emptyBrief(), new Set(), { pastYear: false, datesAssumed: false }), null)
})
