import { countries } from '../data/countries.js'
import type { Experience, ExperienceKind } from './types.js'

/**
 * Rules read straight from what the traveller wrote, so they hold whatever the model returns:
 * which countries a message names, which wishes are really theirs, a correction, a route, flight days.
 */

/** Everyday names that differ from the country list's ("澳洲" for Australia). */
const ALIASES: Array<[string, string]> = [
  ['澳洲', 'AU'],
  ['纽西兰', 'NZ'],
  ['英国', 'GB'],
  ['英格兰', 'GB'],
  ['苏格兰', 'GB'],
  ['美国', 'US'],
  ['南韩', 'KR'],
  ['韩国', 'KR'],
  ['荷兰', 'NL'],
  ['UK', 'GB'],
  ['USA', 'US'],
  ['America', 'US'],
  ['Britain', 'GB'],
  ['England', 'GB'],
  ['Scotland', 'GB'],
  ['Korea', 'KR'],
  ['Holland', 'NL'],
]

/** English country names that are also common words or names. */
const AMBIGUOUS = new Set(['Jordan', 'Chad', 'Jersey', 'Georgia', 'Guernsey', 'Turkey', 'Niger'])

let table: Array<{ name: string; code: string; latin: boolean }> | null = null
function names() {
  if (table) return table
  const rows: Array<{ name: string; code: string; latin: boolean }> = []
  for (const c of countries) {
    for (const n of [c.name.zh, c.name.en]) if (n && n.length >= 2 && !AMBIGUOUS.has(n)) rows.push({ name: n, code: c.code, latin: !/[\u3400-\u9fff]/.test(n) })
  }
  for (const [n, code] of ALIASES) rows.push({ name: n, code, latin: !/[\u3400-\u9fff]/.test(n) })
  // Longest first, so "南韩" wins over "韩", "New Zealand" over "Zealand".
  table = rows.sort((a, b) => b.name.length - a.name.length)
  return table
}

/** After a country name, these words mean food, people or language ("中国菜", "Japanese food"), not a destination. */
const NOT_A_TRIP_ZH = /^(菜|料理|餐|美食|人|话|语|式|风|产|货|籍|大使馆|签证)/
const NOT_A_TRIP_EN = /^\s*(food|cuisine|restaurants?|dishes|embassy|visa|people)\b/i
/** Home, not a destination: "从马来西亚出发", "from Malaysia". */
const FROM_BEFORE = /(从|由|自|from)\s*$/i
const FROM_AFTER = /^\s*(出发|起飞|飞过去|飞往|直飞)/

/**
 * The countries a message names as places to go, in the order written: "七八月的澳洲和新西兰" → AU, NZ.
 * "中国菜" / "Japanese food" do not count.
 */
export function countriesInText(text: string): string[] {
  const found: Array<{ at: number; code: string }> = []
  const taken: Array<[number, number]> = []
  for (const row of names()) {
    const re = row.latin ? new RegExp(`\\b${row.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g') : new RegExp(row.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
    for (const m of text.matchAll(re)) {
      const at = m.index ?? 0
      const end = at + row.name.length
      if (taken.some(([a, b]) => at < b && end > a)) continue
      const after = text.slice(end, end + 12)
      if (row.latin ? NOT_A_TRIP_EN.test(after) : NOT_A_TRIP_ZH.test(after)) continue
      if (FROM_BEFORE.test(text.slice(Math.max(0, at - 6), at)) || FROM_AFTER.test(after)) continue
      taken.push([at, end])
      if (!found.some((f) => f.code === row.code)) found.push({ at, code: row.code })
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.code)
}

/** Words that show the traveller asked for a kind of experience themselves. */
const KIND_WORDS: Record<ExperienceKind, RegExp> = {
  aurora: /极光|北极光|aurora|northern lights/i,
  whales: /鲸|whale|orca/i,
  skiing: /滑雪|雪场|ski/i,
  reindeer: /驯鹿|reindeer/i,
  husky: /哈士奇|雪橇犬|狗拉雪橇|husky|dog ?sled/i,
  christmas: /圣诞|christmas|xmas/i,
  fishing: /钓鱼|海钓|垂钓|fishing/i,
  snow: /雪|snow/i,
  hot_spring: /温泉|泡汤|hot spring|onsen/i,
  fireworks: /烟花|烟火|firework/i,
  festival: /节|祭|festival|carnival|parade/i,
  beach: /海滩|沙滩|海边|beach/i,
  diving: /潜水|浮潜|diving|snorkel/i,
  hiking: /徒步|爬山|登山|健行|hik|trek/i,
  nightlife: /夜生活|酒吧|夜店|蹦迪|nightlife|\bbars?\b|clubbing/i,
  shopping: /购物|逛街|买买买|shopping/i,
  food: /吃|美食|小吃|餐|food|eat/i,
  other: /$^/,
}

/**
 * Only the wishes the traveller actually wrote in this conversation. The model sometimes adds what the
 * season suggests (skiing and whales for New Zealand in July) as if the traveller asked for it; those
 * are dropped here — the reply may still suggest them as ideas.
 */
export function ownWishes(list: Experience[], userText: string): Experience[] {
  const said = userText.toLowerCase()
  // "极光优先级最高" is the wish "极光" with top priority: the priority words are not part of its name.
  const PRIORITY = /\s*[（(]?(优先级?最高|最优先|第一优先|最重要|一定要|必去|top priority|most important|must)[）)]?\s*$/i
  return list.map((e) => (PRIORITY.test(e.need) && e.need.replace(PRIORITY, '').trim() ? { ...e, need: e.need.replace(PRIORITY, '').trim(), top: true } : e)).filter((e) => {
    const need = e.need.trim().toLowerCase()
    if (need.length >= 2 && said.includes(need)) return true
    return KIND_WORDS[e.kind].test(userText)
  })
}

/** "我问的是澳洲" / "不对" / "你在干嘛" / "that's not what I asked": the traveller is correcting the assistant. */
export function isCorrection(text: string): boolean {
  return /我问的是|我说的是|我要的是|不对|不是这个|不是这样|不是这里|你在干嘛|你在干什么|你在说什么|搞错|弄错|错了|答非所问|看清楚|\bI (asked|said|meant)\b|that'?s (not|wrong)|not what I|wrong (place|city|country)|you got it wrong|you'?re wrong/i.test(text)
}

/**
 * The conversation's language: a message in Chinese is Chinese; a message without Chinese (a list of
 * place names, "Helsinki → Rovaniemi") stays in Chinese when the traveller wrote Chinese before; else
 * English for English text, else the interface language.
 */
export function conversationLangOf(text: string, ui: 'zh' | 'en', earlier: string[] = []): 'zh' | 'en' {
  const cjk = /[\u3400-\u9fff]/
  if (cjk.test(text)) return 'zh'
  if (earlier.some((t) => cjk.test(t))) return 'zh'
  if ((text.match(/[A-Za-z]/g) ?? []).length >= 6) return 'en'
  return ui
}

/**
 * A route written with arrows: "吉隆坡 → 赫尔辛基 → 罗瓦涅米 → 特罗姆瑟 → 奥斯陆 → 吉隆坡". When it starts
 * and ends at the same place, that place is home (the origin) and the stops are the ones between.
 */
export function routeInText(text: string): { origin: string | null; stops: string[] } | null {
  const line = text.split(/\n/).find((l) => /(→|->|—>|➡|⇒|=>)/.test(l) && l.split(/→|->|—>|➡|⇒|=>/).length >= 3)
  if (!line) return null
  const raw = line.split(/→|->|—>|➡|⇒|=>/)
  // The first and last pieces can carry the sentence around the route ("路线是 吉隆坡", "吉隆坡。还有…").
  const pieces = (x: string) => x.split(/[,，。：:；;！!？?、]+/).map((p) => p.trim()).filter(Boolean)
  raw[0] = (pieces(raw[0]!).pop() ?? '').replace(/^.*?(路线是|路线为|路线|行程是|route is|route|from)\s*/i, '')
  raw[raw.length - 1] = pieces(raw[raw.length - 1]!)[0] ?? ''
  const parts = raw.map((x) => x.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').trim()).filter(Boolean)
  if (parts.length < 3) return null
  const home = parts[0]!.toLowerCase() === parts[parts.length - 1]!.toLowerCase() ? parts[0]! : null
  const stops = home ? parts.slice(1, -1) : parts
  // A stop passed through twice ("罗瓦涅米 → 萨里塞尔卡 → 罗瓦涅米") is a base once.
  const seen = new Set<string>()
  return { origin: home, stops: stops.filter((s) => (seen.has(s.toLowerCase()) ? false : (seen.add(s.toLowerCase()), true))) }
}

/**
 * "12/20 是航班日、1/3 是回国日": a day that is only the flight out and a day that is only the flight home.
 * Both stay in the trip (they are days of it) but get no sightseeing. Years follow the trip's start.
 */
export function travelDaysInText(text: string, start: string | null, today: string): { out: string | null; home: string | null } {
  const date = String.raw`(?:(\d{4})\s*[年/-]\s*)?(\d{1,2})\s*[月/.-]\s*(\d{1,2})\s*[日号]?`
  const outM = text.match(new RegExp(`${date}\\s*(?:是|为|当天是|那天是)?\\s*(?:去程)?(?:航班日|飞行日|出发日|坐飞机|搭飞机|飞机日)`))
  const homeM = text.match(new RegExp(`${date}\\s*(?:是|为|当天是|那天是)?\\s*(?:回国日|回程日|返程日|回家|回国|返程|回程)`))
  const base = Number((start ?? today).slice(0, 4))
  const startMd = (start ?? today).slice(5)
  const iso = (m: RegExpMatchArray | null, after: string | null): string | null => {
    if (!m) return null
    const mm = String(Number(m[2])).padStart(2, '0')
    const dd = String(Number(m[3])).padStart(2, '0')
    if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return null
    let y = m[1] ? Number(m[1]) : base
    // No year: a date earlier in the year than the start is in the next year (20 Dec → 3 Jan).
    if (!m[1] && `${mm}-${dd}` < startMd) y = base + 1
    const out = `${y}-${mm}-${dd}`
    return after && out < after ? `${y + 1}-${mm}-${dd}` : out
  }
  const out = iso(outM, null)
  return { out, home: iso(homeM, out ?? start) }
}

/**
 * Days per base when the traveller did not fix them: one day for a base that only connects (no wish
 * done there), the rest in proportion to the wishes done there, a top wish counting double. Travel-only
 * days (the flight out and home) are not shared out; they go to the first and last base.
 */
export function weightedDays(total: number, covers: number[][], wishes: Experience[], fixed: Array<number | null>): number[] {
  const n = covers.length
  if (n === 0) return []
  const weight = covers.map((c) => c.reduce((s, i) => s + (wishes[i]?.top ? 2 : 1), 0))
  const out = fixed.map((f) => (f && f > 0 ? f : 0))
  const open = out.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0)
  let left = total - out.reduce((a, b) => a + b, 0)
  if (!open.length) return out
  // Connecting bases: one day each (two when the trip is long enough to rest after a long flight).
  const connect = open.filter((i) => weight[i] === 0)
  const busy = open.filter((i) => weight[i]! > 0)
  for (const i of connect) out[i] = left >= open.length * 3 && i === 0 ? 2 : 1
  left -= connect.reduce((s, i) => s + out[i]!, 0)
  if (!busy.length) {
    // Nothing to weigh by: share evenly.
    for (let k = 0; left > 0; k = (k + 1) % connect.length, left--) out[connect[k]!]!++
    return out
  }
  const sum = busy.reduce((s, i) => s + weight[i]!, 0)
  for (const i of busy) out[i] = Math.max(2, Math.floor((left * weight[i]!) / sum))
  let rest = total - out.reduce((a, b) => a + b, 0)
  // Hand out what is left to the heaviest bases first; take back from the lightest when over.
  const byWeight = [...busy].sort((a, b) => weight[b]! - weight[a]! || a - b)
  for (let k = 0; rest > 0; k = (k + 1) % byWeight.length, rest--) out[byWeight[k]!]!++
  for (let k = byWeight.length - 1; rest < 0 && k >= 0; ) {
    const i = byWeight[k]!
    if (out[i]! > 1) {
      out[i]!--
      rest++
    } else k--
  }
  return out
}

const ZH_NUM: Record<string, number> = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }
const num = (x: string) => (/^\d+$/.test(x) ? Number(x) : (ZH_NUM[x] ?? NaN))

/**
 * Who travels, when the message says it plainly: "2大1小" / "两大一小" / "2 adults 1 child" / "我们是 3 个人"
 * / "带一个孩子". The latest message wins over what was said before.
 */
export function peopleInText(text: string): { total: number; children: number | null } | null {
  const N = String.raw`(\d+|[一两二三四五六七八九十])`
  const ac = text.match(new RegExp(`${N}\\s*(?:个|位)?\\s*大(?:人)?\\s*${N}\\s*(?:个|位)?\\s*小(?:孩|朋友|孩子)?`))
  if (ac) {
    const a = num(ac[1]!)
    const c = num(ac[2]!)
    if (a >= 1 && c >= 0 && a + c <= 100) return { total: a + c, children: c }
  }
  // "两个大人带 1 个孩子" / "2个大人和3个小孩"
  const ak = text.match(new RegExp(`${N}\\s*(?:个|位)?\\s*大人\\s*(?:带|和|加|跟|\\+|，|,)?\\s*${N}\\s*(?:个|位)?\\s*(?:小孩|孩子|儿童|小朋友)`))
  if (ak) {
    const a = num(ak[1]!)
    const c = num(ak[2]!)
    if (a >= 1 && a + c <= 100) return { total: a + c, children: c }
  }
  // "一家四口" / "我们一家三口" / "4 orang" (Malay) / "我和父母" (3) / "我和爸爸" (2).
  {
    const fam = text.match(/一家\s*(\d+|[两二三四五六七八九十])\s*口/) ?? text.match(/(\d+|[两二三四五六七八九十])\s*口人/)
    if (fam) {
      const n = num(fam[1]!)
      if (n >= 1 && n <= 30) return { total: n, children: null }
    }
    const orang = text.match(/\b(\d+)\s*orang\b/i)
    if (orang) {
      const n = Number(orang[1])
      if (n >= 1 && n <= 100) return { total: n, children: null }
    }
    if (/我和(?:我)?(?:爸妈|父母|爸爸妈妈|老爸老妈)|带(?:着)?(?:爸妈|父母)/.test(text) && !/孩子|小孩|宝宝/.test(text)) return { total: 3, children: null }
    if (/(?:我|我自己)?(?:和|带(?:着)?|陪(?:着)?)(?:我)?(?:的)?(?:\d+\s*岁(?:的)?)?(?:爸爸|妈妈|父亲|母亲|老爸|老妈)/.test(text) && !/孩子|小孩|宝宝|父母|爸妈/.test(text)) return { total: 2, children: null }
  }
  // Adults and children said apart: "两个大人，还有一个 5 岁的孩子" / "夫妻俩带孩子" / "我和老婆带两个小孩".
  {
    const AGE = String.raw`(?:\d+\s*岁(?:半)?(?:的)?\s*)?`
    const adults = text.match(new RegExp(`${N}\\s*(?:个|位)?\\s*(?:大人|成人|成年人)`))
    const couple = /夫妻|两口子|我和(?:老婆|老公|太太|先生|妻子|丈夫|女朋友|男朋友|对象)|情侣/.test(text)
    const kidsN = text.match(new RegExp(`${N}\\s*(?:个|位|名)?\\s*${AGE}(?:小孩|孩子|儿童|小朋友|宝宝|娃)`))
    const oneKid = /带(?:着)?(?:一个)?\s*(?:\d+\s*岁(?:半)?(?:的)?\s*)?(?:小孩|孩子|儿子|女儿|宝宝|娃)/.test(text)
    const a = adults ? num(adults[1]!) : couple ? 2 : NaN
    const c = kidsN ? num(kidsN[1]!) : oneKid ? 1 : NaN
    if (a >= 1 && c >= 1 && a + c <= 100) return { total: a + c, children: c }
  }
  const en = text.match(/(\d+)\s*adults?(?:\s*(?:and|&|,|\+)?\s*(\d+)\s*(?:kids?|child(?:ren)?))?/i)
  if (en) {
    const a = Number(en[1])
    const c = en[2] ? Number(en[2]) : 0
    if (a >= 1 && a + c <= 100) return { total: a + c, children: en[2] ? c : null }
  }
  const all = text.match(new RegExp(`(?:我们|一共|总共|共)?\\s*(?:是)?\\s*${N}\\s*(?:个|位)\\s*人(?!民)`)) ?? text.match(/\b(\d+)\s*(?:people|persons|travell?ers|of us)\b/i)
  if (all) {
    const n = num(all[1]!)
    const kids = text.match(new RegExp(`(?:带|含|包括|其中)\\s*${N}\\s*(?:个|位)?\\s*(?:小孩|孩子|儿童|小朋友)`))
    if (n >= 1 && n <= 100) return { total: n, children: kids ? num(kids[1]!) : null }
  }
  return null
}

/** "吃素" / "素食" / "vegetarian" / "全素" / "vegan" / "清真" / "halal". */
export function dietInText(text: string): 'vegetarian' | 'vegan' | 'halal' | null {
  if (/全素|纯素|\bvegan\b/i.test(text)) return 'vegan'
  if (/吃素|素食|不吃肉|\bvegetarian\b/i.test(text)) return 'vegetarian'
  if (/清真|\bhalal\b/i.test(text)) return 'halal'
  return null
}

/** "不想走太多路" / "少走路" / "走不动" / "腿脚不方便" / "not too much walking". */
export function lessWalkingInText(text: string): boolean {
  return /不想走太多|不要走太多|少走路|少走点路|走不动|(?:不要|不想|不能|别|不)爬(?:楼梯|台阶|坡|山)|楼梯太多|no stairs|avoid stairs|不能走太多|腿脚不(?:好|方便)|行动不便|推婴儿车|not (?:too )?much walking|less walking|can'?t walk (?:far|much)|limited mobility/i.test(text)
}

/**
 * Words in the message that read as the place of the trip, without the model: "槟城3天" / "去槟城玩" /
 * "Penang 3 days" / "a trip to Penang". Only candidates: each is looked up on the map before it is used.
 */
export function placeWordsInText(text: string): string[] {
  const out: string[] = []
  const add = (w: string | undefined, at = -1) => {
    // "不要去橘子洲" / "别去…" / "not X": a place they do not want is never where the trip goes.
    if (at >= 0 && /(不要|不想|不去|别|不用|避开|除了|not|no|avoid|skip)\s*(?:去|到)?\s*$/i.test(text.slice(Math.max(0, at - 6), at))) return
    const x = (w ?? '').trim()
    if (x.length >= 2 && !/^(我们|我想|想去|一起|这次|今年|明年|下个月|周末|几|玩|旅行|旅游|自由行|行程|January|February|March|April|May|June|July|August|September|October|November|December)$/.test(x) && !out.includes(x)) out.push(x)
  }
  for (const m of text.matchAll(/([\u4e00-\u9fff]{2,6}?)\s*(?:\d+|[一二两三四五六七八九十]+)\s*(?:天|日|晚|夜)/g)) add(m[1]!.replace(/^(?:去|到|在|想去|我想去|我们去|玩)/, '').replace(/(?:玩|待|住|呆)$/, ''), m.index)
  for (const m of text.matchAll(/(?:去|到|飞|游)([\u4e00-\u9fff]{2,6}?)(?=[，,。、\s\d]|玩|旅|走|看|吃|待|住|$)/g)) add(m[1], m.index)
  for (const m of text.matchAll(/\b([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?)\s+(?:for\s+)?\d+\s*(?:days?|nights?)\b/g)) add(m[1])
  for (const m of text.matchAll(/\b(?:to|in|visit|visiting)\s+([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?)/g)) add(m[1])
  return out.slice(0, 4)
}

const MONEY_CODES: Array<[RegExp, string]> = [
  [/^(?:RM|MYR|马币|令吉|林吉特|ringgit)$/i, 'MYR'],
  [/^(?:S\$|SGD|新币|新加坡元)$/i, 'SGD'],
  [/^(?:US\$|USD|美元|美金)$/i, 'USD'],
  [/^(?:€|EUR|欧元)$/i, 'EUR'],
  [/^(?:฿|THB|泰铢)$/i, 'THB'],
  [/^(?:JPY|日元|日币|円)$/i, 'JPY'],
  [/^(?:CNY|RMB|人民币)$/i, 'CNY'],
  [/^(?:HKD|HK\$|港币)$/i, 'HKD'],
  [/^(?:KRW|韩元)$/i, 'KRW'],
  [/^(?:IDR|Rp|印尼盾)$/i, 'IDR'],
  [/^(?:£|GBP|英镑)$/i, 'GBP'],
]
const codeOf = (w: string) => MONEY_CODES.find(([re]) => re.test(w.trim()))?.[1] ?? null

/**
 * An amount with its currency, as written: "RM3000", "bajet RM2000", "S$1,500", "8000马币", "2万日元".
 * The currency is the one written — RM is ringgit even for a trip to Singapore (it once became SGD).
 */
export function moneyInText(text: string): { amount: number; currency: string } | null {
  const before = text.match(/(RM|MYR|S\$|SGD|US\$|USD|HK\$|€|£|฿|Rp)\s?(\d[\d,，]*(?:\.\d+)?)\s*(万|k\b|K\b)?/)
  const after = text.match(/(\d[\d,，]*(?:\.\d+)?)\s*(万|k\b|K\b)?\s*(马币|令吉|林吉特|ringgit|新币|新加坡元|美元|美金|欧元|泰铢|日元|日币|円|人民币|港币|韩元|印尼盾|英镑|MYR|SGD|USD|EUR|THB|JPY|CNY|HKD|KRW|IDR|GBP)/i)
  const pick = before ? { n: before[2]!, mult: before[3], cur: before[1]! } : after ? { n: after[1]!, mult: after[2], cur: after[3]! } : null
  if (!pick) return null
  const currency = codeOf(pick.cur)
  const amount = Number(pick.n.replace(/[,，]/g, '')) * (pick.mult === '万' ? 10000 : pick.mult ? 1000 : 1)
  return currency && amount > 0 ? { amount, currency } : null
}

/**
 * Flight facts written plainly: landing / leaving times ("10:00 到、20:00 飞", "早上10点落地",
 * "arrive 10:00, fly home 20:00"), the home city ("从吉隆坡出发", "from Kuala Lumpur"), and
 * whether the budget includes flights ("含机票").
 */
export function flightsInText(text: string): { arriveAt?: string; leaveAt?: string; origin?: string; withFlights?: boolean } {
  const out: { arriveAt?: string; leaveAt?: string; origin?: string; withFlights?: boolean } = {}
  const t = (h: string, m: string | undefined, pm = false) => {
    let hh = Number(h)
    if (pm && hh < 12) hh += 12
    return hh <= 23 ? `${String(hh).padStart(2, '0')}:${(m ?? '00').padStart(2, '0')}` : undefined
  }
  const TIME = String.raw`(早上|上午|中午|下午|晚上|傍晚)?\s*(\d{1,2})\s*(?:[:：](\d{2})|点(?:(\d{1,2})分?|半)?)\s*(am|pm)?`
  const arrive = text.match(new RegExp(`${TIME}\\s*(?:的航班)?\\s*(?:到达|抵达|落地|降落|到)`, 'i')) ?? text.match(/\b(?:arriv\w*|land\w*)\s*(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i)
  const leave = text.match(new RegExp(`${TIME}\\s*(?:的?(?:回程)?(?:飞机|航班)|起飞|飞走|飞回|回程|返程|离开|飞|走)`, 'i')) ?? text.match(/\b(?:fly\w*|depart\w*|leav\w*|flight)\s*(?:home\s*)?(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i)
  const read = (m: RegExpMatchArray) =>
    m.length > 5
      ? t(m[2]!, m[3] ?? (m[4] ? m[4] : m[0].includes('半') ? '30' : undefined), /下午|晚上|傍晚/.test(m[1] ?? '') || /pm/i.test(m[5] ?? ''))
      : t(m[1]!, m[2], /pm/i.test(m[3] ?? ''))
  if (arrive) out.arriveAt = read(arrive)
  if (leave && leave.index !== arrive?.index) out.leaveAt = read(leave)
  const from = text.match(/从\s*([\u4e00-\u9fff]{2,6}?)\s*(?:出发|飞|起飞)/) ?? text.match(/\bfrom\s+([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?)\b/)
  // "from Feb 5" / "from March 10" / "from Monday" is a date, not where they fly from.
  const notPlace = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*$|^(mon|tue|wed|thu|fri|sat|sun)[a-z]*day$|^(today|tomorrow|next|the|this|now|then|day|week|month)$/i
  if (from && !notPlace.test(from[1]!.split(' ')[0]!)) out.origin = from[1]
  if (/含机票|包括机票|包含机票|连机票|机票也算|机票在内|including (?:the )?flights|incl\.? flights|flights included|termasuk tiket/i.test(text)) out.withFlights = true
  else if (/不含机票|不包括机票|机票另算|excluding flights|without flights/i.test(text)) out.withFlights = false
  return out
}

/** The pace said in words: "慢节奏" / "悠闲" → relaxed, "紧凑" / "特种兵" → intensive. */
export function paceInText(text: string): 'relaxed' | 'moderate' | 'intensive' | null {
  if (/慢节奏|慢慢玩|悠闲|轻松一点|轻松点|节奏轻松|不赶|不要太赶|休闲|slow pace|relaxed|santai/i.test(text)) return 'relaxed'
  if (/紧凑|特种兵|多去几个|越多越好|packed|intensive|fast pace/i.test(text)) return 'intensive'
  return null
}

/** "今天 / 明天 / 后天 / 大后天" (and "tomorrow") as a date, from today's date in the traveller's place. */
export function relativeDayInText(text: string, today: string): string | null {
  const n = /大后天/.test(text) ? 3 : /后天|day after tomorrow/i.test(text) ? 2 : /明天|明日|tomorrow|esok/i.test(text) ? 1 : /今天|today|hari ini/i.test(text) ? 0 : null
  if (n === null) return null
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const ALLERGENS: Array<[RegExp, string]> = [
  [/花生|peanut|kacang tanah/i, 'peanut'],
  [/坚果|腰果|杏仁|核桃|tree ?nuts?|cashew|almond|walnut/i, 'tree nut'],
  [/海鲜|虾|蟹|贝|甲壳|shellfish|prawn|shrimp|crab|udang/i, 'shellfish'],
  [/鱼(?!香)|(?<!shell)fish(?! sauce)|ikan/i, 'fish'],
  [/鸡蛋|蛋类|\begg/i, 'egg'],
  [/牛奶|乳制品|乳糖|奶制品|milk|dairy|lactose/i, 'milk'],
  [/麸质|小麦|面筋|gluten|wheat|celiac|coeliac/i, 'gluten'],
  [/大豆|黄豆|\bsoy/i, 'soy'],
  [/芝麻|sesame/i, 'sesame'],
]
/** Allergies said in words ("对花生严重过敏", "peanut allergy", "alahan kacang"): English words. */
export function allergiesInText(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/(.{0,12}?)(?:严重)?过敏|allerg\w*\s+(?:to\s+)?([a-z ]{3,20})|([a-z]{3,15})\s+allergy|alah(?:an)?\s+([a-z ]{3,15})/gi)) {
    const near = m[0]
    for (const [re, word] of ALLERGENS) if (re.test(near) && !out.includes(word)) out.push(word)
  }
  return out
}

/** "坐轮椅" → wheelchair; "行动不便 / 拄拐 / 腿脚不好" → limited. */
export function mobilityInText(text: string): 'wheelchair' | 'limited' | null {
  if (/轮椅|wheelchair|kerusi roda/i.test(text)) return 'wheelchair'
  if (/行动不便|腿脚不好|腿脚不便|拄拐|拐杖|走不了远路|走不动|膝盖不好|limited mobility|walking stick|cannot walk far|can't walk far/i.test(text)) return 'limited'
  return null
}

/** They want to travel between cities by train ("坐火车", "by train", "naik kereta api"), unless they said not to. */
export function trainInText(text: string): boolean {
  const m = /(坐|搭|乘|搭乘)(火车|高铁|动车|列车)|火车(去|过去|走|游)|铁路通票|by (train|rail)|take (the|a) train|train (journey|ride|trip)|swiss (travel )?pass|eurail|interrail|naik kereta api/i.exec(text)
  if (!m) return false
  return !/(不|别|不要|不想|not|no|don't)\s*\S{0,3}$/i.test(text.slice(Math.max(0, m.index - 6), m.index))
}

const AVOID_KIND_WORDS: Array<[RegExp, 'temple' | 'church' | 'mosque' | 'museum' | 'shopping']> = [
  [/寺庙|寺院|庙宇|寺|庙|神社|temples?|shrines?|\bwats?\b|pura/i, 'temple'],
  [/教堂|churche?s?|cathedrals?/i, 'church'],
  [/清真寺|mosques?|masjid/i, 'mosque'],
  [/博物馆|美术馆|museums?|galleries/i, 'museum'],
  [/购物|商场|逛街|shopping|malls?/i, 'shopping'],
]

/**
 * Kinds of place ruled out in the message: "不要寺庙", "不去庙", "别排教堂", "no temples", "skip the museums",
 * "tak mahu kuil". Only right after a no-word, so "想看寺庙" is never one.
 */
export function avoidKindsInText(text: string): Array<'temple' | 'church' | 'mosque' | 'museum' | 'shopping'> {
  const out = new Set<'temple' | 'church' | 'mosque' | 'museum' | 'shopping'>()
  const re = /(不要|不想|不去|不看|不用|别|避开|跳过|不排|少去|no|not|skip|avoid|without|don'?t want|tak mahu|tanpa)\s*(去|看|排|安排|the|any|to visit|visiting)?\s*([\u4e00-\u9fa5]{1,4}|[a-z]+(?:\s[a-z]+)?)/gi
  for (const m of text.matchAll(re)) {
    const w = m[3] ?? ''
    for (const [k, kind] of AVOID_KIND_WORDS) if (k.test(w)) out.add(kind)
  }
  return [...out]
}

/** Places named after a no-word ("不要去橘子洲", "别去外滩", "skip Khao San Road"): kept out of the plan. */
export function avoidPlacesInText(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/(?:不要去|不想去|不去|别去|不用去|避开|除了)([\u4e00-\u9fa5A-Za-z]{2,12}?)(?=[，。,.!！?？；;、\s]|和|跟|，|$|想|要|我)/g)) {
    const w = m[1]!.replace(/(那里|那边|这里)$/, '')
    if (w.length >= 2 && !AVOID_KIND_WORDS.some(([k]) => k.test(w) && w.length <= 3)) out.push(w)
  }
  for (const m of text.matchAll(/\b(?:skip|avoid|not|no)\s+(?:going to\s+|visiting\s+)?((?:[A-Z][\w'-]+\s?){1,4})/g)) out.push(m[1]!.trim())
  return [...new Set(out)]
}

/** Words that are a kind of trip, not a named sight ("想去吃美食", "想看海"). */
const NOT_A_SIGHT_WISH = /^(美食|小吃|购物|逛街|历史|文化|自然|风景|海|海边|海滩|沙滩|山|爬山|徒步|拍照|放松|休息|博物馆|寺庙|夜市|夜景|酒吧|温泉|滑雪|看雪|雪|动物|大象|猩猩|红毛猩猩|跳岛|潜水|浮潜|spa|按摩|日出|日落|极光|樱花|红叶|烟花|乐园|主题乐园|景点|地方|那里|这里|一下|看看|走走|玩|吃|买)$/i

/**
 * Sights named after a wish word: "想去长城和故宫" → [长城, 故宫]; "看兵马俑"; "want to see the Louvre and the
 * Eiffel Tower" → [Louvre, Eiffel Tower]. Kinds of trip ("美食", "海滩") are left to the other rules.
 */
export function sightsInText(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/(?<!不|不要|不想|别|不用|不能|没法|无法)(?:想去|想看|要去|要看|去看|参观|打卡|一定要去|必去|想逛|想爬|爬|看)([\u4e00-\u9fa5A-Za-z、和与及跟\s]{2,30}?)(?=[，。,.!！?？；;]|$|还|也|然后|再|吃|住|预算|\d)/g)) {
    for (const part of m[1]!.split(/[、和与及跟\s]+|看|去|逛|参观/)) {
      const w = part.replace(/^(一下|看看|一趟)|(一下|看看)$/g, '').trim()
      if (w.length >= 2 && w.length <= 10 && !NOT_A_SIGHT_WISH.test(w) && !/^(吃|买|住|喝|玩|看|去|逛)/.test(w)) out.push(w)
    }
  }
  for (const m of text.matchAll(/\b(?:see|visit|go to)\s+(?:the\s+)?((?:[A-Z][\w'’-]+\s?){1,4})(?:\s+and\s+(?:the\s+)?((?:[A-Z][\w'’-]+\s?){1,4}))?/g)) {
    for (const w of [m[1], m[2]]) if (w && w.trim().length >= 3) out.push(w.trim())
  }
  return [...new Set(out)].slice(0, 6)
}

const DAY_NUM: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }

/**
 * One named place put into one day: "第2天换成黑风洞", "第三天加上双子塔", "day 2 add Batu Caves".
 * Not a count of a kind ("第2天加2个寺庙" is for the other rule).
 */
export function dayPlaceEditsInText(text: string): Array<{ day: number; place: string }> {
  const out: Array<{ day: number; place: string }> = []
  for (const m of text.matchAll(/第\s*(\d{1,2}|[一二两三四五六七八九十])\s*天\s*(?:的)?(?:换成|改成|改去|换去|加上|加个|加入|加|去|安排|排上?)\s*([^\s，。,.!！?？、和]{2,14})/g)) {
    const day = /\d/.test(m[1]!) ? Number(m[1]) : DAY_NUM[m[1]!] ?? 0
    const place = m[2]!.replace(/(吧|啊|呢|一下)$/, '')
    if (day >= 1 && !/^[\d一二两三四五六七八九十几]+\s*(个|座|间|家|处)/.test(place) && place.length >= 2) out.push({ day, place })
  }
  for (const m of text.matchAll(/\bday\s*(\d{1,2})\s*[:,]?\s*(?:add|go to|visit|replace (?:it |that )?with|swap (?:in|to)|switch to)\s+((?:the\s+)?[A-Z][\w'’-]+(?:\s[A-Z][\w'’-]+){0,4})/gi)) {
    const place = m[2]!.replace(/^the\s+/i, '')
    if (!/^\d/.test(place)) out.push({ day: Number(m[1]), place })
  }
  return out
}

/** Foods they do not eat ("不吃牛肉", "no pork", "tak makan daging lembu"): 'beef' / 'pork'. */
export function noFoodsInText(text: string): string[] {
  const out: string[] = []
  if (/(不吃|不能吃|忌|戒)\s*牛(肉)?|no beef|don'?t eat beef|without beef|tak makan (daging )?lembu|tidak makan (daging )?lembu/i.test(text)) out.push('beef')
  if (/(不吃|不能吃|忌)\s*猪(肉)?|no pork|don'?t eat pork|without pork|tak makan babi|tidak makan babi/i.test(text)) out.push('pork')
  return out
}
