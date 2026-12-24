/**
 * Which decoration the AI input wears today: a Chinese or Western festival when one is near, else the
 * season (northern hemisphere: snow in winter, petals in spring, leaves in autumn). Lunar dates come from
 * the browser's Chinese calendar (Intl, ICU); Easter and Thanksgiving are computed.
 */

export type Festive =
  | 'spring_festival'
  | 'lantern'
  | 'qingming'
  | 'dragon_boat'
  | 'qixi'
  | 'zhongyuan'
  | 'mid_autumn'
  | 'chongyang'
  | 'dongzhi'
  | 'nye'
  | 'new_year'
  | 'april_fools'
  | 'mothers_day'
  | 'fathers_day'
  | 'midsummer'
  | 'oktoberfest'
  | 'valentine'
  | 'easter'
  | 'halloween'
  | 'thanksgiving'
  | 'black_friday'
  | 'christmas'
  | 'winter'
  | 'spring'
  | 'autumn'
  | 'none'

export const FESTIVE_KINDS: Festive[] = ['spring_festival', 'lantern', 'qingming', 'dragon_boat', 'qixi', 'zhongyuan', 'mid_autumn', 'chongyang', 'dongzhi', 'nye', 'new_year', 'april_fools', 'mothers_day', 'fathers_day', 'midsummer', 'oktoberfest', 'valentine', 'easter', 'halloween', 'thanksgiving', 'black_friday', 'christmas', 'winter', 'spring', 'autumn', 'none']

type Ymd = { y: number; m: number; d: number }
const ymd = (date: Date): Ymd => ({ y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() })
const dayNo = (x: Ymd) => Date.UTC(x.y, x.m - 1, x.d) / 86_400_000

/** Lunar month and day (leap months are flagged and never match a festival). */
/**
 * Lunar months the browsers' built-in Chinese calendar (ICU) starts on the wrong day, because the new
 * moon falls within minutes of midnight Beijing time: 2027 正月 (new moon 23:56 on 6 Feb; ICU says 7 Feb)
 * and 2030 正月 (00:07 on 3 Feb; ICU says 2 Feb). Checked against the astronomical new moons for
 * 2025–2035; every other month agrees. [first day, first day of the next month, month]
 */
const LUNAR_FIXES: Array<[string, string, number]> = [
  ['2027-02-06', '2027-03-08', 1],
  ['2030-01-04', '2030-02-03', 12],
  ['2030-02-03', '2030-03-04', 1],
]

export function lunar(date: Date): { month: number; day: number; leap: boolean } | null {
  try {
    const t = ymd(date)
    const iso = `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`
    for (const [from, to, month] of LUNAR_FIXES) {
      if (iso >= from && iso < to) {
        const day = Math.round((Date.UTC(t.y, t.m - 1, t.d) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1
        return { month, day, leap: false }
      }
    }
    const parts = new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: 'UTC', month: 'numeric', day: 'numeric' }).formatToParts(new Date(Date.UTC(t.y, t.m - 1, t.d, 4)))
    const m = parts.find((p) => p.type === 'month')?.value ?? ''
    const d = parts.find((p) => p.type === 'day')?.value ?? ''
    const month = parseInt(m, 10)
    const day = parseInt(d, 10)
    if (!month || !day) return null
    return { month, day, leap: /bis|闰/.test(m) }
  } catch {
    return null
  }
}

/** The sun's apparent ecliptic longitude (degrees) at a moment (Meeus, low precision: about 0.01°). */
export function sunLongitude(ms: number): number {
  const T = (ms / 86_400_000 + 2440587.5 - 2451545) / 36525
  const rad = Math.PI / 180
  const L0 = 280.46646 + 36000.76983 * T
  const M = (357.52911 + 35999.05029 * T) * rad
  const C = (1.914602 - 0.004817 * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M)
  const lon = L0 + C - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * T) * rad)
  return ((lon % 360) + 360) % 360
}

/**
 * The day (Beijing time, as the Chinese calendar counts) a solar term begins: the day during which the
 * sun reaches that longitude — 清明 15°, 冬至 270°. Searched within the days it can fall on.
 */
export function solarTerm(y: number, longitude: number, month: number, fromDay: number, toDay: number): Ymd {
  const behind = (ms: number) => ((longitude - sunLongitude(ms) + 540) % 360) - 180 > 0
  for (let d = fromDay; d <= toDay; d++) {
    const start = Date.UTC(y, month - 1, d) - 8 * 3_600_000
    if (behind(start) && !behind(start + 86_400_000)) return { y, m: month, d }
  }
  return { y, m: month, d: fromDay }
}

/** Western Easter Sunday (anonymous Gregorian algorithm). */
export function easter(y: number): Ymd {
  const a = y % 19
  const b = Math.floor(y / 100)
  const c = y % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return { y, m: month, d: day }
}

/** The n-th given weekday (0 = Sunday) of a month. */
export function nthWeekday(y: number, month: number, weekday: number, n: number): Ymd {
  const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay()
  return { y, m: month, d: 1 + ((weekday - first + 7) % 7) + (n - 1) * 7 }
}

/** US Thanksgiving: the fourth Thursday of November. */
export function thanksgiving(y: number): Ymd {
  return nthWeekday(y, 11, 4, 4)
}

/** Midsummer Eve (Nordic): the Friday between 19 and 25 June. */
export function midsummerEve(y: number): Ymd {
  for (let d = 19; d <= 25; d++) if (new Date(Date.UTC(y, 5, d)).getUTCDay() === 5) return { y, m: 6, d }
  return { y, m: 6, d: 19 }
}

/**
 * Oktoberfest (Munich): it ends on the first Sunday of October — on 3 October when that Sunday is the 1st
 * or 2nd — and starts on the Saturday 15 days before that Sunday.
 */
export function oktoberfest(y: number): { start: Ymd; end: Ymd } {
  const sunday = nthWeekday(y, 10, 0, 1)
  const startMs = Date.UTC(y, 9, sunday.d) - 15 * 86_400_000
  const s = new Date(startMs)
  return { start: { y, m: s.getUTCMonth() + 1, d: s.getUTCDate() }, end: { y, m: 10, d: sunday.d < 3 ? 3 : sunday.d } }
}

export function festiveOn(date: Date): Festive {
  const t = ymd(date)
  const n = dayNo(t)
  const near = (x: Ymd, before: number, after: number) => n >= dayNo(x) - before && n <= dayNo(x) + after
  const l = lunar(date)
  if (l && !l.leap) {
    // 春节: from 小年 (腊月廿三) to 元宵 (正月十五); 元宵 itself gets lanterns of its own.
    if (l.month === 1 && l.day >= 13 && l.day <= 15) return 'lantern'
    if ((l.month === 12 && l.day >= 23) || (l.month === 1 && l.day <= 12)) return 'spring_festival'
    if (l.month === 5 && l.day >= 3 && l.day <= 5) return 'dragon_boat'
    if (l.month === 7 && l.day >= 6 && l.day <= 7) return 'qixi'
    if (l.month === 7 && l.day >= 14 && l.day <= 15) return 'zhongyuan'
    if (l.month === 8 && l.day >= 13 && l.day <= 16) return 'mid_autumn'
    if (l.month === 9 && l.day >= 8 && l.day <= 9) return 'chongyang'
  }
  // Solar terms: 清明 (the day and one either side, as the holiday runs) and 冬至 (the day itself).
  if (near(solarTerm(t.y, 15, 4, 3, 7), 1, 1)) return 'qingming'
  if (t.m === 12 && dayNo(solarTerm(t.y, 270, 12, 20, 23)) === n) return 'dongzhi'
  if (t.m === 12 && t.d === 31) return 'nye'
  if (t.m === 1 && t.d === 1) return 'new_year'
  if (t.m === 12 && t.d >= 15 && t.d <= 26) return 'christmas'
  if (t.m === 2 && (t.d === 13 || t.d === 14)) return 'valentine'
  if (t.m === 4 && t.d === 1) return 'april_fools'
  if (near(nthWeekday(t.y, 5, 0, 2), 1, 0)) return 'mothers_day'
  if (near(nthWeekday(t.y, 6, 0, 3), 1, 0)) return 'fathers_day'
  if (near(midsummerEve(t.y), 0, 1)) return 'midsummer'
  {
    const o = oktoberfest(t.y)
    if (n >= dayNo(o.start) && n <= dayNo(o.end)) return 'oktoberfest'
  }
  if (near(easter(t.y), 2, 1)) return 'easter'
  if ((t.m === 10 && t.d >= 25) || (t.m === 11 && t.d === 1)) return 'halloween'
  // Black Friday: the day after Thanksgiving (before Thanksgiving's "day after" claims it).
  if (n === dayNo(thanksgiving(t.y)) + 1) return 'black_friday'
  if (near(thanksgiving(t.y), 1, 1)) return 'thanksgiving'
  if (t.m === 12 || t.m <= 2) return 'winter'
  if (t.m >= 3 && t.m <= 5) return 'spring'
  if (t.m >= 9 && t.m <= 11) return 'autumn'
  return 'none'
}

/**
 * The festival whose day it is, for the logo's hat: only the day itself (春节 is 正月初一, Christmas is
 * 25 December, Oktoberfest its opening day), never the days around it and never a season.
 */
export function festivalDay(date: Date): HatFestive | null {
  const t = ymd(date)
  const n = dayNo(t)
  const on = (x: Ymd) => dayNo(x) === n
  const l = lunar(date)
  if (l && !l.leap) {
    if (l.month === 1 && l.day === 1) return 'spring_festival'
    if (l.month === 1 && l.day === 15) return 'lantern'
    if (l.month === 5 && l.day === 5) return 'dragon_boat'
    if (l.month === 7 && l.day === 7) return 'qixi'
    if (l.month === 8 && l.day === 15) return 'mid_autumn'
    if (l.month === 9 && l.day === 9) return 'chongyang'
  }
  if (on(solarTerm(t.y, 15, 4, 3, 7))) return 'qingming'
  if (t.m === 12 && on(solarTerm(t.y, 270, 12, 20, 23))) return 'dongzhi'
  if (t.m === 12 && t.d === 31) return 'nye'
  if (t.m === 1 && t.d === 1) return 'new_year'
  if (t.m === 12 && t.d === 25) return 'christmas'
  if (t.m === 2 && t.d === 14) return 'valentine'
  if (t.m === 4 && t.d === 1) return 'april_fools'
  if (on(nthWeekday(t.y, 5, 0, 2))) return 'mothers_day'
  if (on(nthWeekday(t.y, 6, 0, 3))) return 'fathers_day'
  if (on(midsummerEve(t.y))) return 'midsummer'
  if (on(oktoberfest(t.y).start)) return 'oktoberfest'
  if (on(easter(t.y))) return 'easter'
  if (t.m === 10 && t.d === 31) return 'halloween'
  if (on(thanksgiving(t.y))) return 'thanksgiving'
  if (n === dayNo(thanksgiving(t.y)) + 1) return 'black_friday'
  return null
}

/** The festivals the logo has a hat for (中元 stays plain; seasons have none). */
export type HatFestive = Exclude<Festive, 'none' | 'zhongyuan' | 'winter' | 'spring' | 'autumn'>

/** Winter in the northern hemisphere (December–February): frost on the logo and the AI input. */
export function isWinter(date: Date): boolean {
  const m = date.getMonth() + 1
  return m === 12 || m <= 2
}

/** Festivals that fall in winter, so a "?decor=" preview of them shows the frost too. */
export const WINTER_KINDS: Festive[] = ['winter', 'christmas', 'dongzhi', 'nye', 'new_year', 'spring_festival', 'lantern', 'valentine']
