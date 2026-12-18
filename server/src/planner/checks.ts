import { isFullDay, isOpenAccess, isSummerPlace } from './categories.js'
import { needsDaylight } from './ruleEngine.js'
import type { Candidate, Plan, PlanDay, PlanInput, TransferItem, VisitItem } from './types.js'

type Name = { zh: string | null; en: string | null }

/**
 * One item of the "before you go" check: something in the plan that does not work as planned ('fail'),
 * or that the data could not confirm and the traveller should check ('verify'). Text is made by the app
 * from `kind` and the values here, in the reader's language.
 */
export type PlanCheck = {
  level: 'fail' | 'verify'
  kind:
    | 'closed_then' // a place is closed at the time the (edited) plan visits it
    | 'long_transfer' // over ~400 km by road between two cities: flight / night train / bus to book
    | 'winter_drive' // a drive of 2 h or more on winter roads
    | 'season_unknown' // a seasonal place (theme park, beach…) in a cold season, opening not confirmed
    | 'dark_outdoor' // an outdoor place on a polar-night / very short day
    | 'holiday' // a public holiday: places may be closed
    | 'flight_time' // arrival / departure times not known yet
    | 'empty_city' // no sights found for a city
    | 'no_hours' // places whose opening hours could not be found
  /** 0-based day of the trip; null for checks about the whole trip. */
  day: number | null
  date?: string
  names?: Name[]
  from?: string
  to?: string
  km?: number
  minutes?: number
  holiday?: string
  /** long_transfer: in a cold / dark season (driving not advised). */
  winter?: boolean
  /** no_hours: how many places in all, when more than `names` lists. */
  total?: number
}

const DARK_MIN = 240
const MAX_NAMES = 12

const nameOf = (c: Candidate | undefined): Name | null => (c ? { zh: c.name.zh ?? null, en: c.name.en ?? null } : null)
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
const isDark = (d: PlanDay) =>
  d.sun === 'polar_night' || (!!d.sun && typeof d.sun === 'object' && minutesOf(d.sun.set) - minutesOf(d.sun.rise) < DARK_MIN)

/**
 * What to check before going, worked out from the plan, the places and what is known about each day
 * (season, daylight, holidays, transfers). Problems first, then things to verify, in day order.
 */
export function planChecks(input: PlanInput, candidates: Candidate[], plan: Plan): PlanCheck[] {
  const byId = new Map(candidates.map((c) => [c.id, c]))
  const out: PlanCheck[] = []
  const noHours = new Map<string, Name>()
  plan.days.forEach((d, i) => {
    const visits = d.items.filter((x): x is VisitItem => x.kind === 'visit').map((v) => byId.get(v.candidateId)).filter((c): c is Candidate => !!c)
    const names = (cs: Candidate[]) => cs.map(nameOf).filter((n): n is Name => !!n)
    if (d.warnings.includes('closed_then')) out.push({ level: 'fail', kind: 'closed_then', day: i, date: d.date })
    if (d.warnings.includes('empty_city')) {
      const seg = d.segment !== undefined ? input.segments?.[d.segment] : undefined
      out.push({ level: 'verify', kind: 'empty_city', day: i, date: d.date, to: (seg?.destination ?? input.destination).name })
    }
    const t = d.transfer
    if (t?.long) out.push({ level: 'verify', kind: 'long_transfer', day: i, date: d.date, from: t.fromName, to: t.toName, km: t.km, minutes: t.minutes, winter: !!t.winter })
    else if (t && t.mode === 'drive' && t.winter && t.minutes >= 120)
      out.push({ level: 'verify', kind: 'winter_drive', day: i, date: d.date, from: t.fromName, to: t.toName, km: t.km, minutes: t.minutes })
    const edges = [d.arrival, d.departure].filter((e): e is TransferItem => !!e && !e.timeKnown)
    if (edges.length) out.push({ level: 'verify', kind: 'flight_time', day: i, date: d.date })
    if (d.holiday) out.push({ level: 'verify', kind: 'holiday', day: i, date: d.date, holiday: d.holiday, names: names(visits) })
    const seasonal = d.cold ? visits.filter((c) => (isFullDay(c) || isSummerPlace(c)) && !c.openingHours) : []
    if (seasonal.length) out.push({ level: 'verify', kind: 'season_unknown', day: i, date: d.date, names: names(seasonal) })
    const dark = isDark(d) ? visits.filter(needsDaylight) : []
    if (dark.length) out.push({ level: 'verify', kind: 'dark_outdoor', day: i, date: d.date, names: names(dark) })
    // Every place that has opening hours somewhere but none recorded here (temples and shrines too, not only museums).
    for (const c of visits) if (!c.openingHours && !isOpenAccess(c) && !seasonal.includes(c)) noHours.set(c.id, nameOf(c)!)
  })
  if (noHours.size) {
    const all = [...noHours.values()]
    out.push({ level: 'verify', kind: 'no_hours', day: null, names: all.slice(0, MAX_NAMES), ...(all.length > MAX_NAMES ? { total: all.length } : {}) })
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'fail' ? -1 : 1))
}
