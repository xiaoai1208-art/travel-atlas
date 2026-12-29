import type { Lang } from '../i18n/I18nProvider'

const locale = (lang: Lang) => (lang === 'zh' ? 'zh-CN' : 'en-GB')

export function formatNumber(n: number, lang: Lang, maxFractionDigits = 0) {
  return new Intl.NumberFormat(locale(lang), { maximumFractionDigits: maxFractionDigits }).format(n)
}

/** 9640742 → "964万" / "9.6M" */
export function formatCompact(n: number, lang: Lang) {
  return new Intl.NumberFormat(locale(lang), { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}

export function formatDate(iso: string, lang: Lang, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) {
  // Treat YYYY-MM-DD as a calendar date, not UTC midnight.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso)
  return new Intl.DateTimeFormat(locale(lang), opts).format(d)
}

/** "2026年12月8日–9日" / "8–9 Dec 2026": a trip's dates, readable, with the year once. */
export function formatDateRange(start: string, end: string, lang: Lang) {
  if (lang === 'zh') {
    const [y1, m1, d1] = start.split('-').map(Number)
    const [y2, m2, d2] = end.split('-').map(Number)
    if (start === end) return `${y1}年${m1}月${d1}日`
    if (y1 === y2 && m1 === m2) return `${y1}年${m1}月${d1}日–${d2}日`
    if (y1 === y2) return `${y1}年${m1}月${d1}日–${m2}月${d2}日`
    return `${y1}年${m1}月${d1}日–${y2}年${m2}月${d2}日`
  }
  const f = new Intl.DateTimeFormat(locale(lang), { year: 'numeric', month: 'short', day: 'numeric' })
  const a = new Date(`${start}T12:00:00`)
  const b = new Date(`${end}T12:00:00`)
  return start === end ? f.format(a) : f.formatRange(a, b)
}

export function formatTime(iso: string, lang: Lang) {
  return new Intl.DateTimeFormat(locale(lang), { hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
}

const languageNames: Partial<Record<Lang, Intl.DisplayNames>> = {}
const currencyNames: Partial<Record<Lang, Intl.DisplayNames>> = {}

/** Localised language name from an ISO 639 code, falling back to the dataset's English name. */
export function languageName(code: string, fallback: string, lang: Lang) {
  if (lang === 'en') return fallback
  try {
    languageNames[lang] ??= new Intl.DisplayNames(['zh-Hans'], { type: 'language' })
    const n = languageNames[lang]!.of(code)
    return n && n.toLowerCase() !== code.toLowerCase() && n.length > 1 && !/^[a-z]{2,3}$/.test(n) ? n : fallback
  } catch {
    return fallback
  }
}

export function currencyName(code: string, fallback: string, lang: Lang) {
  if (lang === 'en') return fallback
  try {
    currencyNames[lang] ??= new Intl.DisplayNames(['zh-Hans'], { type: 'currency' })
    const n = currencyNames[lang]!.of(code)
    return n && n !== code ? n : fallback
  } catch {
    return fallback
  }
}

/** "RM5,000.00" style amounts (narrow currency symbol). */
export function formatMoney(amount: number, currency: string, lang: Lang) {
  try {
    // Whole amounts without ".00" (RM 2,000): shorter, and fits small cards.
    const whole = Number.isInteger(amount)
    return new Intl.NumberFormat(locale(lang), { style: 'currency', currency, currencyDisplay: 'narrowSymbol', ...(whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}) }).format(amount)
  } catch {
    return `${currency} ${Number.isInteger(amount) ? amount : amount.toFixed(2)}`
  }
}

/** Whole days from start to end inclusive. */
export function tripLength(start: string, end: string) {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1
}

/** Today's date in the browser's time zone as YYYY-MM-DD. */
export function todayIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
