/**
 * A deliberately small reader for OpenStreetMap `opening_hours`, covering the common forms:
 *   "24/7", "Mo-Fr 09:00-18:00; Sa 10:00-14:00", "Tu-Su 11:30-14:30,17:00-22:00", "Mo off", "17:00-02:00".
 * Anything it does not understand (months, week numbers, holidays only, sunrise, comments, "||" fallbacks)
 * gives `null` = unknown, never a guess.
 */
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const
/** A range that ends "earlier" than it starts is read as running past midnight only up to this hour. */
const LATEST_OVERNIGHT_CLOSE = 6 * 60

type Rule = { days: Set<number> | null; ranges: Array<[number, number]> }

function parseDays(sel: string): Set<number> | null | undefined {
  const out = new Set<number>()
  for (const part of sel.split(',')) {
    const p = part.trim()
    if (p === 'PH' || p === 'SH') continue // holidays: cannot be checked, ignore the selector part
    const m = /^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?$/.exec(p)
    if (!m) return undefined
    const a = DAYS.indexOf(m[1] as (typeof DAYS)[number])
    const b = m[2] ? DAYS.indexOf(m[2] as (typeof DAYS)[number]) : a
    for (let i = a; ; i = (i + 1) % 7) {
      out.add(i)
      if (i === b) break
    }
  }
  return out.size ? out : null
}

function parseTimes(s: string): Array<[number, number]> | 'off' | undefined {
  const t = s.trim()
  if (t === 'off' || t === 'closed') return 'off'
  const ranges: Array<[number, number]> = []
  for (const part of t.split(',')) {
    const m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/.exec(part.trim())
    if (!m) return undefined
    const from = Number(m[1]) * 60 + Number(m[2])
    let to = Number(m[3]) * 60 + Number(m[4])
    // Past midnight (17:00-02:00) is normal for bars; "15:00-13:00" is a typo in the source, not a 22-hour day.
    if (to <= from) {
      if (to > LATEST_OVERNIGHT_CLOSE) return undefined
      to += 24 * 60
    }
    if (from > 24 * 60) return undefined
    ranges.push([from, to])
  }
  return ranges.length ? ranges : undefined
}

export function parseOpeningHours(spec: string): Rule[] | 'always' | null {
  const s = spec.trim()
  if (!s) return null
  if (s === '24/7') return 'always'
  if (/\|\||"|\[|week|sunrise|sunset|dawn|dusk|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|easter/i.test(s)) return null
  const rules: Rule[] = []
  for (const raw of s.split(';')) {
    const r = raw.trim()
    if (!r) continue
    const m = /^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?\s*,\s*)*(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)?\s*(.*)$/.exec(r)
    if (!m) return null
    const days = m[1] ? parseDays(m[1].replace(/\s+/g, '')) : null
    if (days === undefined) return null
    if (m[1] && days === null) continue // "PH off" and the like
    const times = m[2] ? parseTimes(m[2]) : undefined
    if (times === undefined) return null
    rules.push({ days, ranges: times === 'off' ? [] : times })
  }
  return rules.length ? rules : null
}

/**
 * Is the place open for the whole window [from, to) (minutes after midnight) on this date?
 * true / false when the hours could be read, null when unknown.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A rule's leading date selector ("Apr-Sep", "Aug 31-Sep 13", "Dec 24,Dec 25"), as month*100+day ranges. */
function dateSelector(rule: string): { ranges: Array<[number, number]>; rest: string } | null {
  let r = rule.trim().replace(/^\d{4}\s+/, '')
  // A day number is never the start of a time ("Feb 10:00" is February, then 10:00).
  const item = /^([A-Z][a-z]{2})(?:\s+(\d{1,2})(?![\d:]))?(?:\s*-\s*(?:([A-Z][a-z]{2})(?:\s+(\d{1,2})(?![\d:]))?|(\d{1,2})(?![\d:])))?/
  const ranges: Array<[number, number]> = []
  for (;;) {
    const m = item.exec(r)
    if (!m || !MONTHS.includes(m[1]!)) break
    const m1 = MONTHS.indexOf(m[1]!) + 1
    const d1 = m[2] ? Number(m[2]) : 1
    let m2 = m1
    let d2 = m[2] && !m[3] && !m[5] ? d1 : 31
    if (m[3] && MONTHS.includes(m[3])) {
      m2 = MONTHS.indexOf(m[3]) + 1
      d2 = m[4] ? Number(m[4]) : 31
    } else if (m[5]) d2 = Number(m[5])
    ranges.push([m1 * 100 + d1, m2 * 100 + d2])
    r = r.slice(m[0].length)
    const comma = /^\s*,\s*/.exec(r)
    if (!comma) break
    r = r.slice(comma[0].length)
  }
  return ranges.length ? { ranges, rest: r.trim() } : null
}

/**
 * Seasons in the recorded hours. A park open "Apr-Sep" (or only some weeks in autumn, as Linnanmäki
 * records it) is closed on a December date. false = closed that date by its season or a dated "off";
 * otherwise the rules that apply that date, or null when the hours have no dates at all.
 */
export function seasonRules(spec: string, date: string): false | string[] | null {
  const md = Number(date.slice(5, 7)) * 100 + Number(date.slice(8, 10))
  const within = ([a, b]: [number, number]) => (a <= b ? md >= a && md <= b : md >= a || md <= b)
  const rules = spec.split(';').map((r) => r.trim()).filter(Boolean)
  const parsed = rules.map((r) => ({ r, sel: dateSelector(r) }))
  if (!parsed.some((p) => p.sel)) return null
  const applying: string[] = []
  for (const p of parsed) {
    if (!p.sel) applying.push(p.r)
    else if (p.sel.ranges.some(within)) {
      if (/^(off|closed)$/i.test(p.sel.rest)) return false
      applying.push(p.sel.rest)
    }
  }
  return applying.length ? applying : false
}

/** Hours the planner can use: plain weekly hours, or hours that only apply in some months / dates. */
export const isUsableHours = (spec: string) => parseOpeningHours(spec) !== null || spec.split(';').some((r) => dateSelector(r.trim()) !== null)

/** "PH off": closed on public holidays. */
export const closedOnHolidays = (spec: string | null | undefined) => !!spec && /\bPH\s+(off|closed)\b/i.test(spec)

export function isOpenDuring(spec: string | null | undefined, date: string, from: number, to: number, holiday = false): boolean | null {
  if (!spec) return null
  if (holiday && closedOnHolidays(spec)) return false
  const season = seasonRules(spec, date)
  if (season === false) return false
  // In season: the times of the rules for that date (unknown if they cannot be read).
  if (season) return season.every((r) => !r) ? null : isOpenDuring(season.join('; '), date, from, to)
  const rules = parseOpeningHours(spec)
  if (rules === null) return null
  if (rules === 'always') return true
  const dow = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7 // Mo = 0
  const prev = (dow + 6) % 7
  // Later rules override earlier ones for the days they name (OpenStreetMap semantics).
  const rangesFor = (d: number) => {
    let ranges: Array<[number, number]> | null = null
    for (const r of rules) if (r.days === null || r.days.has(d)) ranges = r.ranges
    return ranges ?? []
  }
  const today = rangesFor(dow)
  // A range from yesterday that runs past midnight also counts (e.g. Fr 18:00-02:00 on Saturday 01:00).
  const spill = rangesFor(prev)
    .filter(([, b]) => b > 24 * 60)
    .map(([, b]): [number, number] => [0, b - 24 * 60])
  return [...today, ...spill].some(([a, b]) => a <= from && b >= to)
}

/**
 * Hours that cannot be right as recorded: a range like "15:00-13:00" (closing before opening, and not a
 * late-night place), or an hour past 24:00. Such records are shown as unknown, never used to plan.
 */
export function isImplausibleHours(spec: string | null | undefined): boolean {
  if (!spec) return false
  for (const m of spec.matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g)) {
    const from = Number(m[1]) * 60 + Number(m[2])
    const to = Number(m[3]) * 60 + Number(m[4])
    if (from > 24 * 60 || to > 30 * 60 || Number(m[2]) > 59 || Number(m[4]) > 59) return true
    if (to <= from && to > LATEST_OVERNIGHT_CLOSE && to < 24 * 60) return true
  }
  return false
}
