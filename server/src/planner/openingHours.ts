/**
 * A deliberately small reader for OpenStreetMap `opening_hours`, covering the common forms:
 *   "24/7", "Mo-Fr 09:00-18:00; Sa 10:00-14:00", "Tu-Su 11:30-14:30,17:00-22:00", "Mo off", "17:00-02:00".
 * Anything it does not understand (months, week numbers, holidays only, sunrise, comments, "||" fallbacks)
 * gives `null` = unknown, never a guess.
 */
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const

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
    if (to <= from) to += 24 * 60 // past midnight, e.g. 17:00-02:00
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
export function isOpenDuring(spec: string | null | undefined, date: string, from: number, to: number): boolean | null {
  if (!spec) return null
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
