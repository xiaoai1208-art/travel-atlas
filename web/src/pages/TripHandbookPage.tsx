import { createContext, useContext, useEffect, useState } from 'react'
import { useIsFetching } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { ArrowLeft, BedDouble, CalendarDays, CarTaxiFront, Clock, Hourglass, Info, MapPin, Printer, Users, Utensils, Wallet } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Button } from '../components/ui/Button'
import { Flag } from '../components/ui/Flag'
import { ErrorState, LoadingState } from '../components/ui/States'
import { expenseCategoryColor, expenseCategoryLabel } from '../features/budget/labels'
import { useBudget } from '../features/budget/queries'
import { BudgetOver, BudgetUnchecked } from '../features/budget/BudgetView'
import type { BudgetSummary } from '../features/budget/types'
import { checklistCategoryLabel } from '../features/checklist/ChecklistView'
import { useChecklist } from '../features/checklist/queries'
import { CHECKLIST_CATEGORIES } from '../features/checklist/types'
import type { ChecklistItem } from '../features/checklist/types'
import { useCountry, useCountryMedia } from '../features/explore/queries'
import { iconFor } from '../features/explore/WeatherCard'
import { HandbookEssentials } from '../features/guides/HandbookEssentials'
import { useForecast } from '../features/guides/queries'
import type { Forecast } from '../features/guides/queries'
import { nameOf } from '../features/places/PlaceCards'
import { readableHours } from '../features/places/poiLabels'
import { areaTarget, useAreaPlaces } from '../features/places/queries'
import type { Place } from '../features/planner/types'
import { PlanChecks } from '../features/planner/PlanChecks'
import { transportLabel } from '../features/trips/ActivityEditor'
import { activityKind } from '../features/trips/activityKind'
import { useDayDirections, useLocalNames, useTrip, useTripChecks } from '../features/trips/queries'
import { LegBlock } from '../features/trips/LegBlock'
import type { Activity, DayLeg, TripDay, TripDetail } from '../features/trips/types'
import { LangOverride, useI18n } from '../i18n/I18nProvider'
import { ApiError } from '../lib/api'
import { cn } from '../lib/cn'
import { formatDate, formatMoney, todayIso } from '../lib/format'
import { haversineKm } from '../lib/geo'
import { useLocalizedTrip } from '../features/trips/useLocalized'
import { tripCountries } from '../features/trips/countries'
import { useCountryName } from '../features/trips/CountryChips'
import { NotFoundPage } from './NotFoundPage'

type Cover = { url: string; fallbackUrl: string; caption: string | null; credit: string; sourceUrl: string } | null
type Credit = { what: string; credit: string; url: string | null }
type Chip = { icon: ReactNode; text: string }

const pad2 = (n: number) => String(n).padStart(2, '0')
/** After this long the handbook stops waiting: anything still loading prints as "not found". */
const GIVE_UP_MS = 45_000
const GaveUp = createContext(false)
const Compact = createContext(false)
/** Addresses that two different places share (a map lookup's nearest street, not their own): not printed. */
const SharedAddress = createContext<Set<string>>(new Set())
type LocalNames = Record<string, { name: string | null; address: string | null }>
const Local = createContext<LocalNames>({})

/** "☎ +84 24 3824 9494" kept in a place's notes when it was added. */
const phoneOf = (notes: string) => /☎\s*([+\d][\d\s().-]{5,}\d)/.exec(notes)?.[1]?.trim() ?? null

/**
 * Where the night of `day` is spent: a stay entered on that day, else the last one entered before it —
 * unless the trip has moved to another city since (a flight / drive entry after it). The last day of
 * the trip has no night.
 */
function tonightOf(trip: TripDetail, day: TripDay): Activity | null {
  const isMove = (a: Activity) => activityKind(a) === 'transfer'
  // A stay with its number of nights covers exactly those nights.
  for (let i = day.dayIndex; i >= 0; i--) {
    const s = [...(trip.days[i]?.activities ?? [])].reverse().find((a) => isStay(a) && a.nights)
    if (s && i + s.nights! > day.dayIndex) return s
  }
  for (let i = day.dayIndex; i >= 0; i--) {
    const acts = trip.days[i]?.activities ?? []
    const stay = [...acts].reverse().find(isStay)
    // A stay with nights that does not reach this day is over.
    if (stay?.nights) return null
    // A move after the stay on the same day, or on any later day up to this one, ends it.
    if (stay) {
      const moved = trip.days.slice(i, day.dayIndex + 1).some((d, k) => d.activities.some((a, j) => isMove(a) && (k > 0 || j > acts.indexOf(stay))))
      return moved ? null : stay
    }
  }
  return null
}
const isMeal = (a: Activity) => activityKind(a) === 'meal'
const isStay = (a: Activity) => activityKind(a) === 'stay'
/**
 * Planner notes repeat the same disclaimers on every stop; the handbook states them once instead.
 * Recorded opening hours are pulled out and shown as a tag.
 */
const BOILERPLATE = [/^开放时间：未核实/, /^Opening hours: not verified/, /^营业时间与价格未核实/, /^Opening hours and prices not verified/, /^距离上一站直线约/, /^About [\d.]+ km in a straight line/, /^营业时间：信息不可用/, /^Opening hours: information unavailable/]
type Travel = { mode: 'walk' | 'drive' | 'transit'; min: number }
const clockMin = (s: string | null | undefined) => (s && /^\d\d:\d\d/.test(s) ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)) : null)
/** Minutes the timetable leaves between the stop before and this one (for checking the route against it). */
function gapBefore(list: Activity[], i: number): number | undefined {
  const p = list[i - 1]
  const s = clockMin(list[i]?.startTime)
  const ps = clockMin(p?.startTime)
  if (s === null || ps === null || !p?.durationMin) return undefined
  return s - (ps + p.durationMin)
}
function cleanNotes(notes: string): { hours: string | null; travel: Travel | null; rest: string } {
  let hours: string | null = null
  let travel: Travel | null = null
  const rest = notes
    .split('\n')
    .filter((line) => {
      const tz = /^从上一站(步行|打车 \/ 开车|坐地铁 \/ 公交)约 (\d+) 分钟/.exec(line.trim())
      const te = /^About (\d+) min (on foot|by taxi \/ car|by metro \/ bus) from the previous stop/.exec(line.trim())
      if (tz || te) {
        const word = tz ? tz[1] : te![2]
        const mode = word === '步行' || word === 'on foot' ? 'walk' : word === '坐地铁 / 公交' || word === 'by metro / bus' ? 'transit' : 'drive'
        travel = { mode, min: Number(tz ? tz[2] : te![1]) }
        return false
      }
      const m = /^(?:(?:营业|开放)时间（OpenStreetMap 记录，可能已变动）：|Opening hours \(OpenStreetMap record, may have changed\): )(.+?)[。.]\s*(?:价格未核实|Prices not verified|出发前请确认|Check before you go).*$/.exec(line.trim())
      if (m) {
        hours = m[1]
        return false
      }
      return !BOILERPLATE.some((re) => re.test(line.trim()))
    })
    .join('\n')
    .trim()
  return { hours, travel, rest }
}

const sights = (d: TripDay) => d.activities.filter((a) => !isMeal(a) && !isStay(a))

/** A4 with 12 mm margins: the printable area in CSS pixels (96 per inch). */
const PRINT_W = Math.round((186 / 25.4) * 96)
const PRINT_H = Math.round((273 / 25.4) * 96)

/**
 * A day a little over one page (up to 15 %) is printed slightly smaller so it stays on one page instead of
 * spilling a few lines onto a second; a day much longer keeps its size and runs over. Measured at the
 * printed width, without the on-screen padding.
 */
function fitPages() {
  for (const el of document.querySelectorAll<HTMLElement>('.handbook-day')) {
    el.style.removeProperty('--fit')
    el.removeAttribute('data-fit')
    const pad = el.firstElementChild as HTMLElement | null
    const before = { w: el.style.width, p: pad?.style.padding ?? '' }
    el.style.width = `${PRINT_W}px`
    if (pad) pad.style.padding = '0'
    const h = el.scrollHeight
    el.style.width = before.w
    if (pad) pad.style.padding = before.p
    if (h > PRINT_H && h <= PRINT_H * 1.15) {
      el.style.setProperty('--fit', String(Math.floor((PRINT_H / h) * 100) / 100))
      el.setAttribute('data-fit', '')
    }
  }
}

/** Small A4 sheet. `bleed` = no inner padding (cover). */
function Sheet({ children, className, bleed = false }: { children: ReactNode; className?: string; bleed?: boolean }) {
  return (
    <section className={cn('handbook-sheet', className)}>
      <div className={cn(!bleed && 'handbook-pad p-8 sm:p-12')}>{children}</div>
    </section>
  )
}

function Kicker({ children }: { children: ReactNode }) {
  return <div className="font-display text-[11px] font-bold tracking-[0.18em] text-sage-500 uppercase">{children}</div>
}

/** Route map image served by our own server (the key stays there). Hidden if the map is unavailable. */
function StopMap({ stops, h = 360, className }: { stops: Array<{ latlng: [number, number]; label: string }>; h?: number; className?: string }) {
  const { t } = useI18n()
  const [failed, setFailed] = useState(false)
  if (stops.length === 0 || failed) return null
  const pts = stops.slice(0, 30)
  const src = `/api/geo/staticmap?w=800&h=${h}&pts=${pts.map((s) => `${s.latlng[0].toFixed(5)},${s.latlng[1].toFixed(5)}`).join(';')}&labels=${encodeURIComponent(pts.map((s) => s.label).join(';'))}`
  return <img src={src} alt={t('handbook.mapAlt', { n: pts.length })} onError={() => setFailed(true)} className={cn('w-full rounded-xl border border-line object-cover', className)} style={{ aspectRatio: `800 / ${h}` }} />
}

function CoverSheet({ trip, cover, stops }: { trip: TripDetail; cover: Cover; stops: number }) {
  const { t, lang } = useI18n()
  // Largest first; Wikimedia refuses a thumbnail wider than the original, so fall back step by step.
  const sources = cover ? [...new Set([cover.url.replace(/\/\d+px-/, '/1920px-'), cover.url, cover.fallbackUrl])] : []
  const [at, setAt] = useState(0)
  const src = sources[at] ?? null
  // A wide panorama stretched over a whole portrait page is a blur: then it fills only the top half.
  const [wide, setWide] = useState(false)
  const nights = Math.max(0, trip.days.length - 1)
  return (
    <Sheet bleed className="handbook-cover relative">
      <div className="handbook-cover relative flex h-full flex-col justify-end overflow-hidden">
        {src ? (
          <img
            src={src}
            alt={cover?.caption ?? trip.name}
            onLoad={(e) => setWide(e.currentTarget.naturalWidth / Math.max(1, e.currentTarget.naturalHeight) > 1.6)}
            onError={() => setAt((i) => i + 1)}
            data-retry="1"
            className={cn('absolute inset-x-0 top-0 w-full object-cover', wide ? 'h-1/2' : 'h-full')}
          />
        ) : (
          <div className="logo-tile absolute inset-0 flex items-center justify-center">{trip.countryCode && <Flag code={trip.countryCode} className="!h-20 !w-28 opacity-90" />}</div>
        )}
        {wide && <div className="absolute inset-x-0 bottom-0 h-1/2 bg-forest-800" aria-hidden />}
        <div className="absolute inset-0 bg-gradient-to-t from-forest-800/90 via-forest-800/35 to-transparent" />
        <div className="relative p-10 pb-12 text-white sm:p-14">
          <div className="font-display text-[11px] font-bold tracking-[0.25em] uppercase opacity-85">{t('handbook.title')}</div>
          <h1 className="mt-3 font-display text-4xl leading-tight font-bold sm:text-5xl">{trip.name}</h1>
          <p className="mt-3 flex items-center gap-1.5 text-base opacity-95">
            <MapPin className="size-4" aria-hidden /> {trip.destinationName}
          </p>
          <p className="mt-1 text-sm opacity-90">
            {formatDate(trip.startDate, lang, { year: 'numeric', month: 'long', day: 'numeric' })} — {formatDate(trip.endDate, lang, { month: 'long', day: 'numeric' })}
          </p>
          <div className="mt-8 flex flex-wrap gap-2 text-[13px]">
            {[
              t('handbook.daysNights', { d: trip.days.length, n: nights }),
              t('trip.people', { n: trip.travellers }),
              t('handbook.stops', { n: stops }),
            ].map((x) => (
              <span key={x} className="rounded-full border border-white/40 bg-white/15 px-3 py-1 backdrop-blur-sm">
                {x}
              </span>
            ))}
          </div>
          {cover && (
            <p className="mt-8 text-[10px] opacity-75">
              {cover.caption ? `${cover.caption} · ` : ''}
              {t('media.photo')}: {cover.credit}
            </p>
          )}
        </div>
      </div>
    </Sheet>
  )
}

/** Waits until every image inside `root` has loaded or failed (or the time is up). */
function imagesLoaded(root: Element | null, timeoutMs: number): Promise<void> {
  if (!root) return Promise.resolve()
  const pending = [...root.querySelectorAll('img')].filter((img) => !img.complete)
  if (pending.length === 0) return Promise.resolve()
  return new Promise((resolve) => {
    let left = pending.length
    const done = () => {
      left--
      if (left <= 0) resolve()
    }
    for (const img of pending) {
      img.addEventListener('load', done, { once: true })
      img.addEventListener('error', done, { once: true })
    }
    setTimeout(resolve, timeoutMs)
  })
}

function OverviewSheet({ trip, budget }: { trip: TripDetail; budget?: BudgetSummary }) {
  const { t, lang } = useI18n()
  // "出行需求 — 饮食：素食；过敏：花生…" (or "Needs — …"), written by the planner into the trip notes.
  const needsText = (trip.notes ?? '').split('\n').find((l) => /^(出行需求|Needs) — /.test(l.trim()))
  const needs = needsText ? needsText.replace(/^(出行需求|Needs) — /, '').split(/[；;]\s*/).filter(Boolean) : null
  const all = trip.days.flatMap((d) => d.activities.filter((a) => a.latlng && !isMeal(a)).map((a) => ({ latlng: a.latlng!, label: String(d.dayIndex + 1) })))
  return (
    <Sheet>
      <Kicker>{t('handbook.overviewKicker')}</Kicker>
      <h2 className="mt-2 font-display text-3xl font-bold text-ink">{t('handbook.overviewTitle')}</h2>
      <div className="mt-6 grid grid-cols-3 gap-3">
        {[
          { icon: <CalendarDays className="size-4" />, label: t('trip.length'), value: t('trip.days', { n: trip.days.length }) },
          { icon: <Users className="size-4" />, label: t('trip.travellers'), value: t('trip.people', { n: trip.travellers }) },
          { icon: <Wallet className="size-4" />, label: t('trip.budget'), value: trip.budget !== null ? formatMoney(trip.budget, trip.currency, lang) : t('trip.noBudget') },
        ].map((s) => (
          <div key={s.label} className="min-w-0 rounded-xl bg-sage-50 px-3 py-3">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-ink-soft">
              {s.icon} {s.label}
            </div>
            <div className="mt-1 text-[15px] font-bold break-words text-forest-700">{s.value}</div>
          </div>
        ))}
      </div>
      {/* The traveller's needs (diet, allergies, mobility, children) on the first page, not only in the notes. */}
      {needs && (
        <div className="mt-3 rounded-xl border-2 border-warning/50 bg-amber-50 px-4 py-3 text-sm">
          <div className="text-[11px] font-bold text-warning">{t('handbook.needs')}</div>
          <ul className="mt-1 space-y-0.5 font-bold text-ink">
            {needs.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}
      {budget && trip.budget !== null && <BudgetOver s={budget} className="mt-3" />}
      {budget && trip.budget !== null && <BudgetUnchecked s={budget} className="mt-3" />}
      {all.length > 0 && (
        <div className="mt-6">
          <StopMap stops={all} h={Math.max(220, 380 - Math.max(0, trip.days.length - 4) * 45)} />
          <p className="mt-1 text-[10px] text-muted">{t('handbook.mapNoteOverview')}</p>
        </div>
      )}
      <p className="mt-5 flex items-start gap-1.5 rounded-xl border border-line px-3 py-2 text-[11px] leading-relaxed text-ink-soft">
        <Info className="mt-0.5 size-3.5 shrink-0 text-sage-500" aria-hidden /> {t('handbook.disclaimer')}
      </p>
      <ol className="mt-4 divide-y divide-line">
        {trip.days.map((d) => {
          const hi = sights(d).slice(0, 3)
          const thumb = d.activities.find((a) => a.imageUrl)?.imageUrl
          return (
            <li key={d.id} className="handbook-avoid flex items-center gap-4 py-3">
              <div className="w-12 shrink-0 font-display text-2xl font-bold text-sage-500">{pad2(d.dayIndex + 1)}</div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold text-ink-soft">{formatDate(d.date, lang, { month: 'short', day: 'numeric', weekday: 'short' })}</div>
                <div className="truncate text-sm text-ink">{hi.length ? hi.map((a) => a.placeName ?? a.title).join(' · ') : t('handbook.freeDay')}</div>
              </div>
              {thumb && <img src={thumb} alt={hi[0] ? (hi[0].placeName ?? hi[0].title) : ''} className="size-12 shrink-0 rounded-lg object-cover" />}
            </li>
          )
        })}
      </ol>
    </Sheet>
  )
}

function Stop({ a, trip, n, leg, legLoading, gapMin }: { a: Activity; trip: TripDetail; n: number | null; leg?: DayLeg; legLoading?: boolean; gapMin?: number }) {
  const { t, lang } = useI18n()
  const gaveUp = useContext(GaveUp)
  const local = useContext(Local)[a.id]
  const shared = useContext(SharedAddress)
  const address = a.address && !shared.has(a.address.trim()) ? a.address : null
  const meal = isMeal(a)
  const stay = isStay(a)
  const place = a.placeName && !a.title.includes(a.placeName) ? a.placeName : null
  const { hours, travel, rest } = cleanNotes([a.info, a.notes].filter(Boolean).join('\n'))
  const unsure = !!leg && (leg.dir.why === 'no_lookup' || leg.dir.why === 'far') && travel?.mode === 'transit'
  const chips = ([
    hours ? { icon: <Clock className="size-3" />, text: t('handbook.hours', { hours: readableHours(hours, lang) }) } : null,
    a.durationMin ? { icon: <Hourglass className="size-3" />, text: `${t('handbook.duration', { n: a.durationMin })}${a.durationProvenance === 'estimated' ? t('handbook.estimated') : ''}` } : null,
    a.cost !== null ? { icon: <Wallet className="size-3" />, text: formatMoney(a.cost, a.costCurrency ?? trip.currency, lang) } : null,
  ] as Array<Chip | null>).filter((x): x is Chip => x !== null)
  return (
    <li className="handbook-avoid relative grid grid-cols-[3.25rem_1.75rem_minmax(0,1fr)] gap-x-2 pb-5">
      <div className="pt-0.5 text-right text-sm font-bold text-ink">{a.startTime ?? ''}</div>
      <div className="relative flex justify-center">
        <span className="absolute top-6 bottom-[-1.25rem] w-px bg-sage-200" aria-hidden />
        <span
          className={cn(
            'relative z-10 inline-flex size-6 items-center justify-center rounded-full text-[11px] font-bold',
            meal || stay ? 'border border-sage-300 bg-white text-sage-500' : 'bg-sage-500 text-white',
          )}
        >
          {meal ? <Utensils className="size-3" aria-hidden /> : stay ? <BedDouble className="size-3" aria-hidden /> : n}
        </span>
      </div>
      <div className="flex min-w-0 gap-3">
        <div className="min-w-0 flex-1">
          {leg && unsure && travel ? (
            // The plan said metro / bus, and the timetable lookup found nothing to say otherwise: keep the
            // plan's way rather than telling people to take a taxi (the two pages must agree).
            <div className="mb-0.5 text-[10px] font-bold text-sage-500">
              {t('handbook.travelTransit', { n: travel.min })}
              <span className="font-normal text-muted">{t('handbook.transitUnchecked')}</span>
            </div>
          ) : leg ? (
            <LegBlock leg={leg} toLabel={a.placeName ?? a.title} gapMin={gapMin} className="mb-1.5" />
          ) : legLoading && n !== 1 && a.latlng ? (
            <div className="mb-0.5 text-[10px] text-muted">{t(gaveUp ? 'leg.notFound' : 'leg.loading')}</div>
          ) : travel ? (
            <div className="mb-0.5 text-[10px] font-bold text-sage-500">{t(travel.mode === 'walk' ? 'handbook.travelWalk' : travel.mode === 'transit' ? 'handbook.travelTransit' : 'handbook.travelDrive', { n: travel.min })}</div>
          ) : (
            a.transportMode && n !== 1 && activityKind(a) !== 'transfer' && <div className="mb-0.5 text-[10px] font-bold text-sage-500">{t('handbook.by', { mode: t(transportLabel[a.transportMode]) })}</div>
          )}
          <div className={cn('text-[15px] leading-snug', meal || stay ? 'font-medium text-ink-soft' : 'font-bold text-ink')}>{a.title}</div>
          {(place || address) && <div className="mt-0.5 text-[12px] text-ink-soft">{[place, address].filter(Boolean).join(' · ')}</div>}
          {local && (local.name || local.address) && (
            <div className="mt-1 flex items-start gap-1.5 rounded-lg border border-line bg-white px-2 py-1 text-[12.5px] leading-snug text-ink">
              <CarTaxiFront className="mt-0.5 size-3.5 shrink-0 text-sage-500" aria-label={t('handbook.forDriver')} />
              <span>
                {local.name && <span className="font-bold">{local.name}</span>}
                {local.name && local.address && ' · '}
                {local.address}
              </span>
            </div>
          )}
          {a.description && <div className="mt-0.5 text-[12px] text-ink-soft">{a.description}</div>}
          {chips.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {chips.map((c) => (
                <span key={c.text} className="inline-flex items-center gap-1 rounded-full bg-sage-50 px-2 py-0.5 text-[10px] font-bold text-forest-700">
                  {c.icon} {c.text}
                </span>
              ))}
            </div>
          )}
          {rest && <p className="mt-1 line-clamp-3 text-[10.5px] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-line text-muted">{rest}</p>}
        </div>
        {a.imageUrl && <img src={a.imageUrl} alt={a.placeName ?? a.title} className="size-20 shrink-0 rounded-xl object-cover" />}
      </div>
    </li>
  )
}

/** Where the day is spent: the middle of its located stops (multi-city trips move around). */
function dayCentre(day: TripDay): [number, number] | null {
  const pts = day.activities.flatMap((a) => (a.latlng ? [a.latlng] : []))
  if (!pts.length) return null
  const la = pts.reduce((s, p) => s + p[0], 0) / pts.length
  const lo = pts.reduce((s, p) => s + p[1], 0) / pts.length
  return [Math.round(la * 10) / 10, Math.round(lo * 10) / 10]
}

/** "Tonight": where the night is spent, with the local address and phone for the taxi. */
function Tonight({ trip, day }: { trip: TripDetail; day: TripDay }) {
  const { t } = useI18n()
  const local = useContext(Local)
  if (day.dayIndex === trip.days.length - 1) return null
  const stay = tonightOf(trip, day)
  if (!stay) return null
  const l = local[stay.id]
  const phone = phoneOf(`${stay.info}\n${stay.notes}`)
  return (
    <div className="handbook-avoid mt-2 mb-2 flex items-start gap-2 rounded-xl border border-sage-200 px-4 py-2.5 text-[12px] text-ink">
      <BedDouble className="mt-0.5 size-4 shrink-0 text-sage-500" aria-hidden />
      <div className="min-w-0">
        <div>
          <span className="font-bold text-forest-700">{t('handbook.tonight')}</span> {stay.placeName ?? stay.title.replace(/^(住宿：|Stay: )/, '')}
          {stay.address && <span className="text-ink-soft"> · {stay.address}</span>}
        </div>
        {l && (l.name || l.address) && (
          <div className="mt-0.5 font-medium">
            <CarTaxiFront className="mr-1 inline size-3.5 text-sage-500" aria-label={t('handbook.forDriver')} />
            {[l.name, l.address].filter(Boolean).join(' · ')}
          </div>
        )}
        {phone && <div className="mt-0.5 text-ink-soft">☎ {phone}</div>}
      </div>
    </div>
  )
}

function DaySheet({ day, trip, fallbackAt, forecastOn }: { day: TripDay; trip: TripDetail; fallbackAt: [number, number] | null; forecastOn: boolean }) {
  const { t, lang } = useI18n()
  const compact = useContext(Compact)
  const at = dayCentre(day) ?? fallbackAt
  const forecast = useForecast(at, forecastOn)
  const weather: Forecast['daily'][number] | null = forecast.data?.daily.find((w) => w.date === day.date) ?? null
  let n = 0
  const numbered = day.activities.map((a) => (isMeal(a) || isStay(a) ? null : ++n))
  const mapStops = day.activities.flatMap((a, i) => (a.latlng && numbered[i] !== null ? [{ latlng: a.latlng, label: String(numbered[i]) }] : []))
  const hi = sights(day).slice(0, 3)
  const dirs = useDayDirections(trip.id, day.id, day.activities.some((a) => a.latlng))
  const legTo = new Map<string, DayLeg>((dirs.data?.legs ?? []).filter((l) => l.toId).map((l) => [l.toId!, l] as const))
  const home = dirs.data?.legs.find((l) => l.toId === null)
  const timetable = dirs.data?.legs.find((l) => l.dir.timetableDate)?.dir.timetableDate ?? null
  return (
    <Sheet className="handbook-day">
      <div className="flex items-end justify-between gap-4 border-b border-line pb-4">
        <div>
          <Kicker>{t('handbook.dayKicker')}</Kicker>
          <div className="font-display text-6xl leading-none font-bold text-sage-500">{pad2(day.dayIndex + 1)}</div>
        </div>
        <div className="text-right">
          <div className="text-lg font-bold text-ink">{formatDate(day.date, lang, { month: 'long', day: 'numeric' })}</div>
          <div className="text-sm text-ink-soft">{formatDate(day.date, lang, { weekday: 'long' })}</div>
          {weather && (
            <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-sage-50 px-2.5 py-0.5 text-[11px] font-bold text-forest-700" title={t('handbook.forecastSource')}>
              {(() => {
                const Icon = iconFor(weather.weatherCode)
                return <Icon className="size-3.5" aria-hidden />
              })()}
              {Math.round(weather.minC)}° ~ {Math.round(weather.maxC)}°C
              {weather.precipitationProbability !== null && ` · ${t('handbook.rainChance', { p: weather.precipitationProbability })}`}
              <span className="font-medium text-muted">· {t('handbook.forecast')}</span>
            </div>
          )}
        </div>
      </div>
      {hi.length > 0 && <p className="mt-4 text-sm text-ink-soft">{t('handbook.todayHighlights', { list: hi.map((a) => a.placeName ?? a.title).join(lang === 'zh' ? '、' : ', ') })}</p>}
      {mapStops.length > 0 && (
        <div className="mt-4">
          <StopMap stops={mapStops} h={compact ? 200 : mapStops.length <= 2 ? 220 : 300} />
          <p className="mt-1 text-[10px] text-muted">{t('handbook.mapNote')}</p>
        </div>
      )}
      {day.activities.length === 0 ? (
        <p className="mt-8 text-center text-sm text-muted">{t('handbook.freeDay')}</p>
      ) : (
        <ol className="mt-6">
          {day.activities.map((a, i) => (
            <Stop key={a.id} a={a} trip={trip} n={numbered[i]} leg={legTo.get(a.id)} legLoading={dirs.isLoading} gapMin={gapBefore(day.activities, i)} />
          ))}
        </ol>
      )}
      {home && (
        <div className="mb-4 grid grid-cols-[3.25rem_1.75rem_minmax(0,1fr)] gap-x-2">
          <div />
          <div className="flex justify-center pt-1">
            <BedDouble className="size-4 text-sage-500" aria-hidden />
          </div>
          <div>
            <div className="mb-1 text-[12px] font-bold text-ink">{t('leg.backTo', { place: home.toName })}</div>
            <LegBlock leg={home} />
          </div>
        </div>
      )}
      {dirs.data && dirs.data.legs.length > 0 && (
        <p className="mb-2 text-[10px] leading-relaxed text-muted">
          {timetable
            ? t('leg.source', { date: formatDate(timetable, lang, { month: 'long', day: 'numeric', weekday: 'short' }) })
            : t('leg.sourceNoTransit')}
          {!dirs.data.hasStay && ` ${t('leg.noStay')}`}
        </p>
      )}
      {dirs.isError && <p className="mb-2 text-[10px] text-muted">{t('leg.failed')}</p>}
      <Tonight trip={trip} day={day} />
      {day.notes && (
        <div className="handbook-avoid mt-2 rounded-xl bg-sage-50 px-4 py-3 text-[12px] whitespace-pre-line text-ink">
          <span className="font-bold text-forest-700">{t('trip.dayNotes')}：</span>
          {day.notes}
        </div>
      )}
    </Sheet>
  )
}

function BudgetBlock({ b }: { b: BudgetSummary }) {
  const { t, lang } = useI18n()
  const rows = b.byCategory.map((c) => ({ ...c, value: Math.max(c.planned, c.actual) })).filter((c) => c.value > 0)
  const max = Math.max(...rows.map((r) => r.value), 1)
  const tiles = [
    { label: t('trip.budget'), value: b.budget !== null ? formatMoney(b.budget, b.currency, lang) : '—' },
    { label: t('handbook.planned'), value: formatMoney(b.plannedTotal, b.currency, lang) },
    { label: t('handbook.actual'), value: formatMoney(b.actualTotal, b.currency, lang) },
    { label: t('handbook.remaining'), value: b.remaining !== null ? formatMoney(b.remaining, b.currency, lang) : '—' },
  ]
  return (
    <div className="handbook-avoid">
      <h3 className="flex items-center gap-2 font-display text-xl font-bold text-ink">
        <Wallet className="size-5 text-sage-500" aria-hidden /> {t('handbook.budget')}
      </h3>
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {tiles.map((x) => (
          <div key={x.label} className="rounded-xl bg-sage-50 px-3 py-2.5">
            <div className="text-[10px] font-bold text-ink-soft">{x.label}</div>
            <div className="mt-0.5 text-sm font-bold text-forest-700">{x.value}</div>
          </div>
        ))}
      </div>
      <ul className="mt-5 space-y-2.5">
        {rows.map((r) => (
          <li key={r.category} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3 text-[12px]">
            <span className="font-medium text-ink">{t(expenseCategoryLabel[r.category])}</span>
            <div>
              <div className="h-2.5 rounded-full bg-sage-50">
                <div className="h-2.5 rounded-full" style={{ width: `${(r.planned / max) * 100}%`, background: expenseCategoryColor[r.category] }} />
              </div>
              <div className="mt-0.5 text-[10.5px] text-ink-soft">
                {t('handbook.planned')} {formatMoney(r.planned, b.currency, lang)} · {t('handbook.actual')} {formatMoney(r.actual, b.currency, lang)}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[10px] text-muted">{t('handbook.budgetNote')}</p>
    </div>
  )
}

function ChecklistBlock({ items }: { items: ChecklistItem[] }) {
  const { t } = useI18n()
  const open = items.filter((i) => !i.done)
  return (
    <div className="handbook-avoid">
      <h3 className="font-display text-xl font-bold text-ink">{t('handbook.checklist')}</h3>
      <p className="mt-1 text-[12px] text-ink-soft">{t('handbook.checklistProgress', { done: items.length - open.length, total: items.length })}</p>
      <div className="mt-4 columns-1 gap-8 sm:columns-2">
        {CHECKLIST_CATEGORIES.map((c) => {
          const list = open.filter((i) => i.category === c)
          if (list.length === 0) return null
          return (
            <div key={c} className="handbook-avoid mb-4">
              <div className="mb-1 text-[11px] font-bold tracking-wide text-sage-500">{t(checklistCategoryLabel[c])}</div>
              <ul className="space-y-1.5">
                {list.map((i) => (
                  <li key={i.id} className="flex items-start gap-2 text-[13px] text-ink">
                    <span className="mt-0.5 inline-block size-3.5 shrink-0 rounded border border-sage-300" aria-hidden />
                    <span>
                      {i.title}
                      {i.assignee && <span className="text-[11px] text-muted"> · {i.assignee}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** A printable travel handbook (browser print → "Save as PDF"). Only data the user entered or the app sourced. */
export function TripHandbookPage() {
  const [params] = useSearchParams()
  const want = params.get('lang')
  const body = <HandbookBody />
  return want === 'zh' || want === 'en' ? <LangOverride lang={want}>{body}</LangOverride> : body
}

function HandbookBody() {
  const { id = '' } = useParams()
  const { t, lang } = useI18n()
  const [params, setParams] = useSearchParams()
  const q = useTrip(id)
  const budget = useBudget(id)
  const checklist = useChecklist(id)
  const checks = useTripChecks(id)
  const localNames = useLocalNames(id)
  const media = useCountryMedia()
  const countryName = useCountryName()
  const trip = useLocalizedTrip(q.data)
  const centre = trip?.latlng ?? null
  const area = useAreaPlaces(
    areaTarget({ latlng: centre ?? [0, 0], radiusKm: 5, name: (trip?.cityName ?? trip?.destinationName ?? '').split(' · ')[0], countryCode: trip?.countryCode ?? null }),
    !!centre,
  )

  const country = useCountry(q.data?.countryCode ?? '', !!q.data?.countryCode)
  const weatherAt = q.data?.latlng ?? country.data?.media?.capital?.latlng ?? null
  const daysAway = q.data ? (new Date(`${q.data.startDate}T00:00:00`).getTime() - Date.now()) / 86_400_000 : Infinity
  const forecastOn = daysAway < 15 && !!q.data && q.data.endDate >= todayIso()
  const fetching = useIsFetching()
  const [printing, setPrinting] = useState(false)
  // Never wait for ever: after GIVE_UP_MS printing is allowed and what is missing prints as "not found".
  const [gaveUp, setGaveUp] = useState(false)
  const [printOk, setPrintOk] = useState(false)
  const compact = params.get('compact') === '1'
  useEffect(() => {
    const timer = setTimeout(() => setGaveUp(true), GIVE_UP_MS)
    return () => clearTimeout(timer)
  }, [])
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  // Printing with Ctrl+P (not the button) also fits the days.
  useEffect(() => {
    window.addEventListener('beforeprint', fitPages)
    return () => window.removeEventListener('beforeprint', fitPages)
  }, [])
  // A photo that cannot load (offline, removed from Commons) is left out rather than printed as a broken icon.
  useEffect(() => {
    const hide = (e: Event) => {
      const el = e.target
      if (el instanceof HTMLImageElement && !el.dataset.retry && el.closest('.handbook-pages')) el.style.display = 'none'
    }
    document.addEventListener('error', hide, true)
    return () => document.removeEventListener('error', hide, true)
  }, [])
  // "Save as PDF" names the file after the page title: the trip's name, not the app's.
  const fileName = trip ? t('handbook.fileName', { name: trip.name }) : null
  useEffect(() => {
    if (!fileName) return
    const before = document.title
    document.title = fileName.replace(/[\\/:*?"<>|]/g, ' ')
    return () => {
      document.title = before
    }
  }, [fileName])

  if (q.isError && q.error instanceof ApiError && q.error.status === 404) return <NotFoundPage />
  if (q.isPending) return <LoadingState />
  if (q.isError || !trip) return <ErrorState message={q.error?.message ?? ''} onRetry={() => q.refetch()} />

  // Cover: the destination's best-known sight with a photo, else the country's landmark photo.
  let cover: Cover = null
  // A cover should show the place itself: landmarks, heritage and scenery rather than an exhibition hall.
  const coverScore = (p: Place) =>
    p.sitelinks * (p.whs ? 1.5 : 1) * (p.categories.some((c) => c === 'architecture' || c === 'history' || c === 'nature') ? 1 : 0.5) * (p.indoor ? 0.6 : 1)
  const sight = [...(area.data?.attractions ?? [])]
    .filter((p) => p.image?.url && centre && haversineKm(centre, p.latlng) < 15)
    .sort((a, b) => coverScore(b) - coverScore(a))[0]
  if (sight?.image) {
    cover = {
      url: sight.image.url.replace(/\/\d+px-/, '/1280px-'),
      fallbackUrl: sight.image.url,
      caption: nameOf(sight, lang),
      credit: [sight.image.author ?? t('media.unknownAuthor'), sight.image.licence ?? t('media.unknownLicence'), 'Wikimedia Commons'].join(' · '),
      sourceUrl: sight.image.sourceUrl,
    }
  } else if (!(centre && area.isPending)) {
    // Only once the city's own photos are known, so a country landmark never flashes in first.
    const lm = trip.countryCode ? media.data?.landmarks[trip.countryCode] : undefined
    if (lm?.image) {
      cover = {
        url: lm.image.largeUrl,
        fallbackUrl: lm.image.url,
        caption: lm.primary ? ((lang === 'zh' ? lm.primary.nameZh : lm.primary.nameEn) ?? lm.primary.nameEn) : null,
        credit: [lm.image.author ?? t('media.unknownAuthor'), lm.image.licence ?? t('media.unknownLicence'), 'Wikimedia Commons'].join(' · '),
        sourceUrl: lm.image.sourceUrl,
      }
    }
  }
  const coverPending = !!centre && area.isPending
  // Print only once every page has its data (each country's essentials, weather) and every map / photo has
  // loaded: printing earlier gave "not recorded" everywhere, a missing country page and blank maps.
  const notReady = printing || (!gaveUp && (coverPending || fetching > 0))
  const stillLoading = gaveUp && fetching > 0 && online
  const printWhenReady = async () => {
    setPrinting(true)
    try {
      await imagesLoaded(document.querySelector('.handbook-pages'), gaveUp ? 5_000 : 20_000)
    } finally {
      setPrinting(false)
    }
    fitPages()
    window.print()
  }

  // Places to see: not the journeys, breaks, free time or the app's evening notes.
  const stops = trip.days.reduce((s, d) => s + d.activities.filter((a) => activityKind(a) === 'visit' && a.sourceProvider !== 'planner').length, 0)
  const credits: Credit[] = [
    ...(cover ? [{ what: cover.caption ?? t('handbook.coverPhoto'), credit: cover.credit, url: cover.sourceUrl }] : []),
    ...trip.days.flatMap((d) => d.activities.filter((a) => a.imageUrl && a.imageAttribution).map((a) => ({ what: a.placeName ?? a.title, credit: a.imageAttribution!, url: a.sourceUrl }))),
  ]
  const sharedAddresses = (() => {
    const by = new Map<string, Set<string>>()
    for (const a of trip.days.flatMap((d) => d.activities)) {
      if (!a.address) continue
      const k = a.address.trim()
      by.set(k, (by.get(k) ?? new Set()).add((a.placeName ?? a.title).trim()))
    }
    return new Set([...by].filter(([, names]) => names.size > 1).map(([k]) => k))
  })()
  const hasBudget = budget.data && (budget.data.plannedTotal > 0 || budget.data.actualTotal > 0)
  // What is still wrong with the plan, said before printing (a handbook is what people carry on the trip).
  const fails = (checks.data?.checks ?? []).filter((c) => c.level === 'fail')
  const noStays = trip.days.length > 1 && !trip.days.some((d) => d.activities.some(isStay))
  const issues = fails.length > 0 || noStays
  const hasChecklist = (checklist.data?.length ?? 0) > 0

  return (
    <Container className="pt-8">
      <div className="no-print mx-auto mb-5 flex max-w-[210mm] flex-wrap items-center justify-between gap-3">
        <Link to={`/trips/${trip.id}?tab=export`} className="inline-flex items-center gap-1 text-[13px] font-bold text-ink-soft hover:text-ink">
          <ArrowLeft className="size-4" /> {trip.name}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-line bg-surface p-0.5" role="group" aria-label={t('handbook.language')}>
            {(['zh', 'en'] as const).map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={lang === l}
                onClick={() => {
                  const p = new URLSearchParams(params)
                  p.set('lang', l)
                  setParams(p, { replace: true })
                }}
                className={cn('rounded-full px-3 py-1 text-xs font-bold', lang === l ? 'bg-sage-500 text-white' : 'text-ink-soft hover:text-ink')}
              >
                {l === 'zh' ? '中文' : 'English'}
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-soft">
            <input
              type="checkbox"
              checked={compact}
              onChange={(e) => {
                const p = new URLSearchParams(params)
                if (e.target.checked) p.set('compact', '1')
                else p.delete('compact')
                setParams(p, { replace: true })
              }}
            />
            {t('handbook.compact')}
          </label>
          <Button icon={<Printer className="size-4" />} onClick={() => void printWhenReady()} disabled={notReady || (issues && !printOk)}>
            {notReady ? t('handbook.preparing') : stillLoading ? t('handbook.printAnyway') : t('handbook.print')}
          </Button>
        </div>
      </div>
      <p className="no-print mx-auto mb-6 max-w-[210mm] text-xs text-ink-soft">{t('handbook.printHint')}</p>
      {issues && (
        <div role="alert" className="no-print mx-auto -mt-3 mb-6 max-w-[210mm] rounded-xl border border-warning/40 bg-amber-50 px-4 py-3 text-sm text-ink">
          <div className="font-bold text-warning">{t('handbook.issuesTitle')}</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
            {fails.length > 0 && <li>{t('handbook.issuesFails', { n: fails.length })}</li>}
            {noStays && <li>{t('handbook.issuesNoStays')}</li>}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            <Link to={`/trips/${trip.id}?tab=${fails.length ? 'overview' : 'stay'}`} className="font-bold text-forest-700 underline">
              {t('handbook.issuesFix')}
            </Link>
            <label className="inline-flex items-center gap-1.5 font-bold text-ink-soft">
              <input type="checkbox" checked={printOk} onChange={(e) => setPrintOk(e.target.checked)} />
              {t('handbook.issuesPrintAnyway')}
            </label>
          </div>
        </div>
      )}
      {!online && <p className="no-print mx-auto -mt-4 mb-6 max-w-[210mm] text-xs text-warning">{t('handbook.offline')}</p>}
      {stillLoading && <p className="no-print mx-auto -mt-4 mb-6 max-w-[210mm] text-xs text-warning">{t('handbook.stillLoading', { n: fetching })}</p>}

      <GaveUp.Provider value={gaveUp}>
      <SharedAddress.Provider value={sharedAddresses}>
      <Local.Provider value={localNames.data?.places ?? {}}>
      <Compact.Provider value={compact}>
      <div className={cn('handbook-pages', compact && 'handbook-compact')}>
      <CoverSheet key={cover?.url ?? 'none'} trip={trip} cover={cover} stops={stops} />
      <OverviewSheet trip={trip} budget={budget.data} />
      {/* Trips made by the planner: what to fix or verify before going, right after the overview. */}
      {/* Usually short: the next page follows on below it instead of leaving most of a page blank. */}
      {checks.data?.planUpdatedAt && (
        <Sheet className="handbook-flow">
          <Kicker>{t('check.kicker')}</Kicker>
          <h2 className="mt-2 font-display text-3xl font-bold text-ink">{t('check.title')}</h2>
          <p className="mt-3 mb-5 text-xs leading-relaxed text-ink-soft">{t('check.intro')}</p>
          <PlanChecks checks={checks.data.checks} />
        </Sheet>
      )}
      {/* One "before you go" page per country of the trip. */}
      {tripCountries(trip).map((code, _, all) => (
        <Sheet key={code}>
          <HandbookEssentials
            trip={trip}
            code={code}
            kicker={<Kicker>{t('handbook.essentialsKicker')}</Kicker>}
            title={
              <h2 className="mt-2 font-display text-3xl font-bold text-ink">
                {t('handbook.essentialsTitle')}
                {all.length > 1 && <span className="ml-2 inline-flex items-center gap-2 align-middle text-xl"><Flag code={code} className="!h-5 !w-7" /> {countryName(code)}</span>}
              </h2>
            }
          />
        </Sheet>
      ))}
      {trip.days.map((d) => (
        <DaySheet key={d.id} day={d} trip={trip} fallbackAt={weatherAt} forecastOn={forecastOn} />
      ))}
      {(hasBudget || hasChecklist) && (
        <Sheet>
          <Kicker>{t('handbook.prepKicker')}</Kicker>
          <h2 className="mt-2 mb-6 font-display text-3xl font-bold text-ink">{t('handbook.prepTitle')}</h2>
          <div className="space-y-10">
            {hasBudget && <BudgetBlock b={budget.data!} />}
            {hasChecklist && <ChecklistBlock items={checklist.data!} />}
          </div>
        </Sheet>
      )}
      <Sheet>
        {trip.notes && (
          <div className="mb-8">
            <Kicker>{t('trip.notesLabel')}</Kicker>
            <p className="mt-3 text-sm leading-relaxed whitespace-pre-line text-ink">{trip.notes}</p>
          </div>
        )}
        <Kicker>{t('handbook.creditsKicker')}</Kicker>
        <p className="mt-3 text-[11px] leading-relaxed text-ink-soft">{t('handbook.sources')}</p>
        {credits.length > 0 && (
          <ul className="mt-3 space-y-1 text-[10.5px] text-ink-soft">
            {credits.map((c, i) => (
              <li key={i} className="[overflow-wrap:anywhere]">
                <span className="font-medium text-ink">{c.what}</span> — {c.credit}
                {c.url && <span className="text-muted"> · {c.url}</span>}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-8 border-t border-line pt-3 text-[10px] text-muted">{t('handbook.footer', { date: formatDate(todayIso(), lang, { year: 'numeric', month: 'long', day: 'numeric' }) })}</p>
      </Sheet>
      </div>
      </Compact.Provider>
      </Local.Provider>
      </SharedAddress.Provider>
      </GaveUp.Provider>
    </Container>
  )
}
