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
