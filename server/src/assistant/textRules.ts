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
  return /不想走太多|不要走太多|少走路|少走点路|走不动|不能走太多|腿脚不(?:好|方便)|行动不便|推婴儿车|not (?:too )?much walking|less walking|can'?t walk (?:far|much)|limited mobility/i.test(text)
}

/**
 * Words in the message that read as the place of the trip, without the model: "槟城3天" / "去槟城玩" /
 * "Penang 3 days" / "a trip to Penang". Only candidates: each is looked up on the map before it is used.
 */
export function placeWordsInText(text: string): string[] {
  const out: string[] = []
  const add = (w: string | undefined) => {
    const x = (w ?? '').trim()
    if (x.length >= 2 && !/^(我们|我想|想去|一起|这次|今年|明年|下个月|周末|几|玩|旅行|旅游|自由行|行程|January|February|March|April|May|June|July|August|September|October|November|December)$/.test(x) && !out.includes(x)) out.push(x)
  }
  for (const m of text.matchAll(/([\u4e00-\u9fff]{2,6}?)\s*(?:\d+|[一二两三四五六七八九十]+)\s*(?:天|日|晚|夜)/g)) add(m[1]!.replace(/^(?:去|到|在|想去|我想去|我们去|玩)/, '').replace(/(?:玩|待|住|呆)$/, ''))
  for (const m of text.matchAll(/(?:去|到|飞|游)([\u4e00-\u9fff]{2,6}?)(?=[，,。、\s\d]|玩|旅|走|看|吃|待|住|$)/g)) add(m[1])
  for (const m of text.matchAll(/\b([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?)\s+(?:for\s+)?\d+\s*(?:days?|nights?)\b/g)) add(m[1])
  for (const m of text.matchAll(/\b(?:to|in|visit|visiting)\s+([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?)/g)) add(m[1])
  return out.slice(0, 4)
}
