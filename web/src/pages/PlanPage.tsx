import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import {
  ArrowDown,
  ArrowUp,
  CalendarRange,
  Car,
  Coffee,
  Database,
  ExternalLink,
  Info,
  BedDouble,
  ListChecks,
  Map as MapIcon,
  MapPin,
  Plane,
  Plus,
  RefreshCw,
  Save,
  Sunset,
  Trash2,
  TriangleAlert,
  Utensils,
  TrainFront,
  Wallet,
  WandSparkles,
  X,
} from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Button, ButtonLink, IconButton } from '../components/ui/Button'
import { Card, CardTitle } from '../components/ui/Card'
import { CreditLine, RemoteImage } from '../components/ui/CommonsImage'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { AdvisoryBanner } from '../components/ui/AdvisoryBanner'
import { DayJump, useDayInView } from '../components/ui/DayJump'
import { PageHeader } from '../components/ui/PageHeader'
import { ProvenanceBadge } from '../components/ui/ProvenanceBadge'
import { StatTile } from '../components/ui/StatTile'
import { ErrorState, LoadingState } from '../components/ui/States'
import { weatherKey } from '../features/explore/labels'
import { iconFor } from '../features/explore/WeatherCard'
import { categoryLabel, dayWarningLabel, paceLabel, planWarningLabel } from '../features/planner/labels'
import { PlanChecks } from '../features/planner/PlanChecks'
import { celebrate } from '../lib/celebrate'
import { useApplyPlan, useDeletePlan, useEditPlan, usePlan, useRegenerateDay } from '../features/planner/queries'
import { visitIds } from '../features/planner/types'
import { cuisinesOf, readableHours } from '../features/places/poiLabels'
import { DayChips, TravelMap } from '../features/map/TravelMap'
import type { MapStop } from '../features/map/TravelMap'
import type { MealItem, Place, PlanDay, PlanView, VisitItem } from '../features/planner/types'
import { useI18n } from '../i18n/I18nProvider'
import type { Lang } from '../i18n/I18nProvider'
import { formatDate, formatMoney, formatNumber } from '../lib/format'

const nameOf = (p: Place, lang: Lang) => (lang === 'zh' ? (p.name.zh ?? p.name.en) : (p.name.en ?? p.name.zh)) ?? p.id
const descOf = (p: Place, lang: Lang) => (lang === 'zh' ? p.description.zh : p.description.en) ?? null

/** Editing helpers: every change sends the full list of visits per day; the server re-times the days. */
function useEdits(view: PlanView) {
  const edit = useEditPlan(view.id)
  const lists = () => view.plan.days.map(visitIds)
  return {
    pending: edit.isPending,
    error: edit.error,
    move(day: number, from: number, to: number) {
      const l = lists()
      const [x] = l[day].splice(from, 1)
      l[day].splice(to, 0, x)
      edit.mutate(l)
    },
    toDay(day: number, index: number, target: number) {
      const l = lists()
      const [x] = l[day].splice(index, 1)
      l[target].push(x)
      edit.mutate(l)
    },
    remove(day: number, index: number) {
      const l = lists()
      l[day].splice(index, 1)
      edit.mutate(l)
    },
    add(id: string, target: number) {
      const l = lists()
      l[target].push(id)
      edit.mutate(l)
    },
  }
}

type Edits = ReturnType<typeof useEdits>

function PlaceLinks({ place }: { place: Place }) {
  const { t, lang } = useI18n()
  const wiki = lang === 'zh' ? (place.wikipedia.zh ?? place.wikipedia.en) : (place.wikipedia.en ?? place.wikipedia.zh)
  const link = 'inline-flex items-center gap-0.5 text-xs text-ink-soft underline hover:text-ink'
  return (
    <>
      <a href={place.sourceUrl} target="_blank" rel="noreferrer" className={link}>
        {place.source === 'geoapify' ? 'OpenStreetMap' : 'Wikidata'} <ExternalLink className="size-3" />
      </a>
      {wiki && (
        <a href={wiki} target="_blank" rel="noreferrer" className={link}>
          {t('planner.plan.wikipedia')} <ExternalLink className="size-3" />
        </a>
      )}
      {place.website && (
        <a href={place.website} target="_blank" rel="noreferrer" className={link}>
          {t('planner.plan.website')} <ExternalLink className="size-3" />
        </a>
      )}
    </>
  )
}

function VisitRow({ view, dayIndex, item, index, count, edits }: { view: PlanView; dayIndex: number; item: VisitItem; index: number; count: number; edits: Edits }) {
  const { t, lang } = useI18n()
  const place = view.places[item.candidateId]
  if (!place) return null
  const desc = descOf(place, lang)
  return (
    <li className="rounded-card border border-line bg-surface p-4 shadow-card">
      <div className="flex gap-4">
        <div className="w-12 shrink-0 pt-0.5 text-sm font-bold text-ink">
          {item.start}
          <div className="text-xs font-normal text-muted">{item.end}</div>
        </div>
        <div className="hidden w-24 shrink-0 sm:block">
          <RemoteImage src={place.image?.url} alt={nameOf(place, lang)} className="aspect-[4/3] w-24 rounded-lg" />
        </div>
        <div className="min-w-0 flex-1">
          {/* Phones: the photo goes on top of the text instead of a side thumbnail. */}
          {place.image?.url && <RemoteImage src={place.image.url} alt={nameOf(place, lang)} className="mb-2 aspect-[16/9] w-full rounded-lg sm:hidden" />}
          <div className="font-bold text-ink">
            {nameOf(place, lang)}
            {item.includesLunch && <span className="ml-1 text-xs font-normal text-ink-soft">{t('planner.plan.lunchInside')}</span>}
          </div>
          <div className="mt-0.5 flex flex-wrap gap-1">
            {place.categories.map((c) => (
              <span key={c} className="rounded-full bg-sage-100 px-2 py-0.5 text-xs font-bold text-forest-700">
                {t(categoryLabel[c])}
              </span>
            ))}
            {place.indoor && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-800">{t('planner.plan.indoor')}</span>}
            {place.whs && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-warning">{t('planner.plan.whs')}</span>}
          </div>
          {desc && <p className="mt-1 text-xs text-ink-soft">{desc}</p>}
          <dl className="mt-1.5 grid gap-0.5 text-xs text-ink-soft">
            <div className="flex flex-wrap items-center gap-1.5">
              <dt className="sr-only">{t('planner.plan.stay')}</dt>
              <dd>{t('planner.plan.stayAbout', { n: item.visitMin })}</dd>
            </div>
            {item.travelMin != null && item.travelMode ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <dd>
                  {t(item.travelMode === 'walk' ? 'planner.plan.travelWalk' : item.travelMode === 'transit' ? 'planner.plan.travelTransit' : 'planner.plan.travelDrive', { n: item.travelMin })}
                  {item.legKm !== null && <span className="text-muted"> · {t('planner.plan.legShort', { km: formatNumber(item.legKm, lang, 1) })}</span>}
                </dd>
              </div>
            ) : (
              item.legKm !== null && <dd>{t('planner.plan.leg', { km: formatNumber(item.legKm, lang, 1) })}</dd>
            )}
            {place.address && (
              <div className="flex items-start gap-1">
                <MapPin className="mt-0.5 size-3 shrink-0" aria-hidden />
                <dd>{place.address}</dd>
              </div>
            )}
          </dl>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <PlaceLinks place={place} />
          </div>
          {place.image && <CreditLine credit={place.image} className="mt-1" />}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-start">
          <IconButton label={t('activity.up')} disabled={index === 0 || edits.pending} onClick={() => edits.move(dayIndex, index, index - 1)}>
            <ArrowUp className="size-4" />
          </IconButton>
          <IconButton label={t('activity.down')} disabled={index === count - 1 || edits.pending} onClick={() => edits.move(dayIndex, index, index + 1)}>
            <ArrowDown className="size-4" />
          </IconButton>
          <IconButton label={t('planner.plan.remove')} tone="danger" disabled={edits.pending} onClick={() => edits.remove(dayIndex, index)}>
            <X className="size-4" />
          </IconButton>
        </div>
      </div>
      {view.plan.days.length > 1 && (
        <div className="mt-2 flex items-center justify-end gap-2 text-xs text-ink-soft">
          <label htmlFor={`move-${item.candidateId}`}>{t('activity.moveTo')}</label>
          <select
            id={`move-${item.candidateId}`}
            className="field-control !min-h-8 !w-auto !py-1 !text-xs"
            value={dayIndex}
            disabled={edits.pending}
            onChange={(e) => edits.toDay(dayIndex, index, Number(e.target.value))}
          >
            {view.plan.days.map((d, i) => (
              <option key={d.date} value={i}>
                {t('planner.day', { n: i + 1 })} · {formatDate(d.date, lang)}
              </option>
            ))}
          </select>
        </div>
      )}
    </li>
  )
}

function MealRow({ view, item }: { view: PlanView; item: MealItem }) {
  const { t, lang } = useI18n()
  const place = item.suggestionId ? view.places[item.suggestionId] : null
  return (
    <li className="flex gap-4 rounded-card border border-dashed border-line-strong bg-page px-4 py-3">
      <div className="w-12 shrink-0 text-sm font-bold text-ink">{item.start}</div>
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex items-center gap-1.5 font-bold text-ink">
          <Utensils className="size-3.5" aria-hidden /> {t(item.meal === 'lunch' ? 'planner.plan.lunch' : 'planner.plan.dinner')}
          <span className="text-xs font-normal text-muted">
            {item.start}–{item.end}
          </span>
        </div>
        {place ? (
          <div className="mt-0.5 text-xs text-ink-soft">
            {t('planner.plan.mealNear', { name: nameOf(place, lang), km: formatNumber(item.suggestionKm ?? 0, lang, 1) })}
            <span className="ml-1.5 inline-flex flex-wrap items-center gap-2 align-middle">
              <PlaceLinks place={place} />
            </span>
            {cuisinesOf(place.cuisine, lang) && <div className="text-xs text-ink-soft">{cuisinesOf(place.cuisine, lang)}</div>}
            <div className="text-xs text-muted">
              {place.openingHours
                ? t('planner.plan.mealHoursOsm', { hours: readableHours(place.openingHours, lang) })
                : t('planner.plan.mealUnverified')}
            </div>
          </div>
        ) : (
          <div className="mt-0.5 text-xs text-ink-soft">{t('planner.plan.mealNone')}</div>
        )}
      </div>
    </li>
  )
}

function DaySection({ view, day, index, edits }: { view: PlanView; day: PlanDay; index: number; edits: Edits }) {
  const { t, lang } = useI18n()
  const regen = useRegenerateDay(view.id)
  const [variant, setVariant] = useState(1)
  const visits = day.items.filter((i): i is VisitItem => i.kind === 'visit')
  const Icon = day.weather ? iconFor(day.weather.weatherCode) : null
  return (
    <section id={`plan-day-${index}`} data-day={index} aria-labelledby={`day-${index}`} className="scroll-mt-32 rounded-card border border-line bg-surface/60 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`day-${index}`} className="text-base font-bold text-ink">
            {t('planner.day', { n: index + 1 })} · {formatDate(day.date, lang, { month: 'short', day: 'numeric', weekday: 'short' })}
            {day.segment !== undefined && view.input.segments?.[day.segment] && (
              <span className="ml-2 rounded-full bg-sage-100 px-2 py-0.5 align-middle text-xs font-bold text-forest-700">{view.input.segments[day.segment].destination.name}</span>
            )}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
            {day.weather && Icon ? (
              <span className="inline-flex items-center gap-1" title="Open-Meteo">
                <Icon className="size-4 text-sage-500" aria-hidden />
                {t(weatherKey(day.weather.weatherCode))} · {Math.round(day.weather.minC)}–{Math.round(day.weather.maxC)}°C
                {day.weather.precipitationProbability !== null && ` · ${t('planner.plan.rainChance', { n: day.weather.precipitationProbability })}`}
              </span>
            ) : (
              <span>{t('planner.plan.noForecast')}</span>
            )}
            {day.rainy && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-800">{t('planner.plan.rainyDay')}</span>}
            {day.holiday && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-warning" title={day.holiday}>
                {t('planner.plan.holiday')}
              </span>
            )}
            {visits.length > 1 && <span>· {t('planner.plan.dayKm', { km: formatNumber(day.totalKm, lang, 1) })}</span>}
            {day.sun && (
              <span className="inline-flex items-center gap-1" title={t('planner.plan.sunSource')}>
                <Sunset className="size-3.5 text-sage-500" aria-hidden />
                {day.sun === 'polar_night'
                  ? t('planner.plan.polarNight')
                  : day.sun === 'midnight_sun'
                    ? t('planner.plan.midnightSun')
                    : t('planner.plan.sun', { rise: day.sun.rise, set: day.sun.set })}
              </span>
            )}
          </div>
        </div>
        <Button
          variant="secondary"
          size="sm"
          icon={<RefreshCw className="size-3.5" />}
          loading={regen.isPending}
          disabled={edits.pending}
          onClick={() => {
            regen.mutate({ day: index, variant })
            setVariant((v) => v + 1)
          }}
        >
          {t('planner.plan.regenerate')}
        </Button>
      </div>
      {day.climate && (
        <p className="mb-2 text-xs text-ink-soft">
          {t('planner.plan.climate', {
            what: t(day.climate.minC > 2 ? 'planner.plan.rain' : 'planner.plan.rainSnow'),
            min: Math.round(day.climate.minC),
            max: Math.round(day.climate.maxC),
            wet: Math.round(day.climate.wetDayShare * 100),
            from: day.climate.years[0] ?? '',
            to: day.climate.years[day.climate.years.length - 1] ?? '',
          })}
        </p>
      )}
      {regen.isError && <p className="mb-2 text-xs text-danger">{t('planner.err.regenerate')}</p>}
      {day.warnings.length > 0 && (
        <ul className="mb-3 space-y-1">
          {day.warnings.map((w) => (
            <li key={w} className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-warning">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {t(dayWarningLabel[w])}
            </li>
          ))}
        </ul>
      )}
      {day.items.length === 0 ? (
        <p className="rounded-card border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-soft">{t('planner.plan.emptyDay')}</p>
      ) : (
        <ol className="space-y-2.5">
          {day.items.map((item, i) => {
            if (item.kind === 'visit') {
              const vi = visits.indexOf(item)
              return <VisitRow key={`${item.candidateId}-${i}`} view={view} dayIndex={index} item={item} index={vi} count={visits.length} edits={edits} />
            }
            if (item.kind === 'meal') return <MealRow key={`meal-${i}`} view={view} item={item} />
            if (item.kind === 'transfer' && item.edge)
              return (
                <li key={`edge-${i}`} className="flex gap-4 rounded-xl bg-sage-50 px-4 py-3 text-sm text-ink">
                  {/* The row's own moment: landing on day 1, leaving the city for the airport on the last day (the flight time is in the note). */}
                  <div className="w-12 shrink-0 font-bold">{item.timeKnown ? item.start : '—'}</div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold">
                      <Plane className="size-4 text-sage-500" aria-hidden />
                      {item.flightDay
                        ? t(item.edge === 'arrive' ? 'planner.plan.flightOutTitle' : 'planner.plan.flightHomeTitle', { city: item.edge === 'arrive' ? item.toName : item.fromName })
                        : item.edge === 'arrive'
                          ? t('planner.plan.arriveTitle', { city: item.toName })
                          : t('planner.plan.leaveTitle', { city: item.fromName })}
                      {!item.timeKnown && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-warning">{t('planner.plan.provisional')}</span>}
                    </div>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {item.flightDay
                        ? t('planner.plan.flightDayNote')
                        : item.edge === 'arrive'
                        ? t(item.timeKnown ? 'planner.plan.arriveKnown' : 'planner.plan.arriveUnknown', { time: item.start, ready: item.end })
                        : t(item.timeKnown ? 'planner.plan.leaveKnown' : 'planner.plan.leaveUnknown', { time: item.start, flight: item.end })}
                    </p>
                  </div>
                </li>
              )
            if (item.kind === 'transfer')
              return (
                <li key={`transfer-${i}`} className="flex gap-4 rounded-xl bg-sage-50 px-4 py-3 text-sm text-ink">
                  <div className="w-12 shrink-0 font-bold">{item.start}</div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold">
                      {item.mode === 'flight' && !item.long ? <Plane className="size-4 text-sage-500" aria-hidden /> : item.mode === 'train' ? <TrainFront className="size-4 text-sage-500" aria-hidden /> : <Car className="size-4 text-sage-500" aria-hidden />}
                      {t('planner.plan.transferTitle', { from: item.fromName, to: item.toName })}
                    </div>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {item.long
                        ? t(item.rail === true ? 'planner.plan.transferLongRail' : item.rail === false ? 'planner.plan.transferLongNoRail' : 'planner.plan.transferLong', { km: item.km, h: formatNumber(Math.round(item.minutes / 6) / 10, lang, 1) }) +
                          (item.winter ? ` ${t('planner.plan.winterNoDrive')}` : '')
                        : item.mode === 'flight'
                          ? t('planner.plan.transferFlight', { km: item.km })
                          : item.mode === 'train'
                            ? t('planner.plan.transferTrain', { h: formatNumber(Math.round(item.minutes / 6) / 10, lang, 1) })
                            : t(item.source === 'routed' ? 'planner.plan.transferRouted' : 'planner.plan.transferRough', {
                              h: formatNumber(Math.round(item.minutes / 6) / 10, lang, 1),
                              km: item.km,
                            }) + (item.winter ? ` ${t('planner.plan.winterDrive')}` : '')}
                    </p>
                  </div>
                </li>
              )
            return (
              <li key={`rest-${i}`} className="flex gap-4 px-4 py-1.5 text-xs text-ink-soft">
                <div className="w-12 shrink-0 font-bold">{item.start}</div>
                <div className="flex items-center gap-1.5">
                  <Coffee className="size-3.5" aria-hidden /> {t(item.free ? 'planner.plan.free' : 'planner.plan.rest', { from: item.start, to: item.end })}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

function Alternatives({ view, edits }: { view: PlanView; edits: Edits }) {
  const { t, lang } = useI18n()
  const [target, setTarget] = useState(0)
  if (view.alternatives.length === 0) return null
  return (
    <Card className="p-5">
      <CardTitle
        icon={<Plus />}
        actions={
          view.plan.days.length > 1 && (
            <label className="flex items-center gap-2 text-xs text-ink-soft">
              {t('planner.alt.addTo')}
              <select className="field-control !min-h-8 !w-auto !py-1 !text-xs" value={target} onChange={(e) => setTarget(Number(e.target.value))}>
                {view.plan.days.map((d, i) => (
                  <option key={d.date} value={i}>
                    {t('planner.day', { n: i + 1 })}
                  </option>
                ))}
              </select>
            </label>
          )
        }
      >
        {t('planner.alt.title')}
      </CardTitle>
      <p className="mb-3 text-xs text-ink-soft">{t('planner.alt.hint', { n: view.candidateCount })}</p>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {view.alternatives.map((id) => {
          const p = view.places[id]
          if (!p) return null
          return (
            <li key={id} className="flex min-w-0 items-start gap-3 rounded-xl border border-line bg-surface p-2.5">
              <RemoteImage src={p.image?.url} alt={nameOf(p, lang)} className="aspect-square w-14 shrink-0 rounded-lg" placeholder={<MapPin className="size-4" />} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-ink">{nameOf(p, lang)}</div>
                <div className="truncate text-xs text-ink-soft">
                  {p.categories.map((c) => t(categoryLabel[c])).join(' · ')}
                  {p.categories.length > 0 && ' · '}
                  {t('planner.alt.fromCentre', { km: formatNumber(p.distanceFromCentreKm, lang, 1) })}
                </div>
                <a href={p.sourceUrl} target="_blank" rel="noreferrer" className="text-xs text-muted underline">
                  Wikidata
                </a>
              </div>
              <IconButton label={t('planner.alt.add', { n: target + 1 })} disabled={edits.pending} onClick={() => edits.add(id, target)}>
                <Plus className="size-4" />
              </IconButton>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function PlanBody({ view }: { view: PlanView }) {
  const { t, lang } = useI18n()
  const navigate = useNavigate()
  const edits = useEdits(view)
  const apply = useApplyPlan(view.id)
  const del = useDeletePlan()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const activeDay = useDayInView(view.plan.days.length, 'plan-day-')
  const { input, plan } = view
  const days = plan.days.length
  const perDay = input.budget !== null ? input.budget / days : null

  return (
    <Container className="pb-16">
      <PageHeader
        eyebrow={t('nav.planner')}
        eyebrowIcon={<WandSparkles />}
        title={t('planner.plan.title', { destination: input.destination.name, n: days })}
        description={[
          `${formatDate(input.startDate, lang, { year: 'numeric', month: 'short', day: 'numeric' })} – ${formatDate(input.endDate, lang, { month: 'short', day: 'numeric' })}`,
          t('planner.guided.peopleAnswer', { n: input.travellers }),
          t(paceLabel[input.pace]),
          input.preferences.map((c) => t(categoryLabel[c])).join('、'),
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <ButtonLink to="/planner" variant="secondary" icon={<CalendarRange className="size-4" />}>
              {t('planner.plan.new')}
            </ButtonLink>
            {view.tripId ? (
              <ButtonLink to={`/trips/${view.tripId}`} icon={<Save className="size-4" />}>
                {t('planner.plan.openTrip')}
              </ButtonLink>
            ) : (
              <Button
                icon={<Save className="size-4" />}
                loading={apply.isPending}
                disabled={edits.pending || plan.days.every((d) => d.items.length === 0)}
                onClick={() => apply.mutate({ lang }, { onSuccess: (r) => { celebrate(); navigate(`/trips/${r.tripId}`) } })}
              >
                {t('planner.plan.save')}
              </Button>
            )}
          </>
        }
      />
      {apply.isError && <p className="mb-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{t('planner.err.apply')}</p>}
      {edits.error && <p className="mb-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{t('planner.err.edit')}</p>}
      <AdvisoryBanner className="mb-4" countries={[input.destination.countryCode, ...(input.segments ?? []).map((sg) => sg.destination.countryCode)].filter((c): c is string => !!c)} />

      <DayJump
        prefix="plan-day-"
        active={activeDay}
        label={t('planner.plan.dayNav')}
        labels={plan.days.map((d, i) => `${t('planner.day', { n: i + 1 })} · ${formatDate(d.date, lang, { month: 'numeric', day: 'numeric' })}`)}
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {/* What to confirm before going: one line, opened on request — the days come first. */}
          {(plan.warnings.length > 0 || (view.checks?.length ?? 0) > 0) && (
            <details className="group rounded-card border border-line bg-surface px-4 py-3">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-bold text-ink [&::-webkit-details-marker]:hidden">
                <ListChecks className="size-4 shrink-0 text-warning" aria-hidden />
                {t('planner.plan.toConfirm', { n: plan.warnings.length + (view.checks?.length ?? 0) })}
                <span className="ml-auto text-xs font-normal text-ink-soft group-open:hidden">{t('planner.plan.showDetails')}</span>
                <span className="ml-auto hidden text-xs font-normal text-ink-soft group-open:inline">{t('planner.plan.hideDetails')}</span>
              </summary>
              <div className="mt-3 space-y-3">
                {plan.warnings.length > 0 && (
                  <ul className="space-y-1.5">
                    {plan.warnings.map((w) => (
                      <li key={w} className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-warning">
                        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {t(planWarningLabel[w])}
                      </li>
                    ))}
                  </ul>
                )}
                {view.checks && view.checks.length > 0 && (
                  <>
                    <p className="text-xs leading-relaxed text-ink-soft">{t('check.intro')}</p>
                    <PlanChecks checks={view.checks} />
                  </>
                )}
              </div>
            </details>
          )}
          {/* Said once here instead of on every card ("estimated" 19 times was noise). */}
          <p className="flex items-start gap-1.5 text-xs text-ink-soft">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {t('planner.plan.provenanceOnce')}
          </p>
          {plan.days.map((d, i) => (
            <DaySection key={d.date} view={view} day={d} index={i} edits={edits} />
          ))}
          {view.plan.stays && view.plan.stays.length > 0 && (
            <Card className="p-5">
              <CardTitle icon={<BedDouble />}>{t('planner.stays.title')}</CardTitle>
              <ul className="space-y-2 text-sm">
                {view.plan.stays.map((st) => (
                  <li key={st.dayIndex} className="rounded-xl border border-line px-3 py-2">
                    <div className="font-bold text-ink">
                      {t('planner.stays.row', { day: st.dayIndex + 1, nights: st.nights })} · {st.name}
                    </div>
                    {st.address && <div className="text-xs text-ink-soft">{st.address}</div>}
                    {st.alternatives.length > 0 && <div className="mt-0.5 text-xs text-muted">{t('planner.stays.alternatives', { list: st.alternatives.map((a) => a.name).join(' · ') })}</div>}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">{t('planner.stays.note')}</p>
            </Card>
          )}
          <Alternatives view={view} edits={edits} />
        </div>

        <aside className="space-y-4">
          <Card className="p-5">
            <CardTitle icon={<WandSparkles />}>{t('planner.method.title')}</CardTitle>
            <p className="text-xs leading-relaxed text-ink-soft">{t('planner.method.body', { buffer: plan.bufferMin })}</p>
          </Card>
          <Card className="p-5">
            <CardTitle icon={<Wallet />}>{t('planner.budget.title')}</CardTitle>
            {input.budget === null ? (
              <p className="text-xs text-ink-soft">{t('planner.budget.none')}</p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <StatTile label={t('planner.budget.total')} value={formatMoney(input.budget, input.currency, lang)} emphasis />
                <StatTile label={t('planner.budget.perDay')} value={formatMoney(perDay!, input.currency, lang)} />
                <StatTile label={t('planner.budget.perPersonDay')} value={formatMoney(perDay! / input.travellers, input.currency, lang)} />
              </div>
            )}
            <div className="mt-3 flex items-start gap-1.5 text-xs text-ink-soft">
              <ProvenanceBadge kind="unavailable" className="shrink-0" />
              <span>{t('planner.budget.costs')}</span>
            </div>
          </Card>
          <Card className="p-5">
            <CardTitle icon={<Database />}>{t('planner.sources.title')}</CardTitle>
            <ul className="space-y-1.5 text-xs text-ink-soft">
              <li>
                <a className="underline" href="https://www.wikidata.org/" target="_blank" rel="noreferrer">Wikidata</a> — {t('planner.sources.wikidata', { n: view.candidateCount })}
              </li>
              <li>
                <a className="underline" href="https://commons.wikimedia.org/" target="_blank" rel="noreferrer">Wikimedia Commons</a> — {t('planner.sources.commons')}
              </li>
              <li>
                <a className="underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> — {t('planner.sources.weather')}
              </li>
              <li>
                {input.destination.osmUrl ? (
                  <a className="underline" href={input.destination.osmUrl} target="_blank" rel="noreferrer">OpenStreetMap</a>
                ) : (
                  'Wikidata'
                )}{' '}
                — {t('planner.sources.destination', { name: input.destination.displayName })}
              </li>
            </ul>
            <p className="mt-2 text-xs text-muted">{t('planner.sources.generated', { date: formatDate(view.createdAt, lang, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}</p>
          </Card>
          <Button variant="danger" size="sm" icon={<Trash2 className="size-3.5" />} onClick={() => setConfirmDelete(true)}>
            {t('planner.plan.delete')}
          </Button>
          {/* The map stays in view beside the days and shows the day being read. */}
          <div className="lg:sticky lg:top-32">
            <PlanMap view={view} followDay={activeDay + 1} />
          </div>
        </aside>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        danger
        title={t('planner.plan.deleteTitle')}
        message={t(view.tripId ? 'planner.plan.deleteBodyTrip' : 'planner.plan.deleteBody')}
        confirmLabel={t('action.delete')}
        busy={del.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => del.mutate(view.id, { onSuccess: () => navigate('/planner') })}
      />
    </Container>
  )
}

/** The plan on a map, one day at a time (all days on request); it follows the day being read. */
function PlanMap({ view, followDay }: { view: PlanView; followDay?: number }) {
  const { t, lang } = useI18n()
  const [day, setDay] = useState<number | null>(1)
  useEffect(() => {
    if (followDay) setDay((d) => (d === null ? d : followDay))
  }, [followDay])
  const stops: MapStop[] = view.plan.days.flatMap((d, di) => {
    let n = 0
    return d.items.flatMap((item, ii): MapStop[] => {
      if (item.kind === 'visit') {
        const p = view.places[item.candidateId]
        if (!p) return []
        n++
        return [{ id: `${di}-${ii}`, latlng: p.latlng, label: String(n), title: nameOf(p, lang), subtitle: `${item.start}–${item.end}`, kind: 'visit', day: di + 1, image: p.image?.url ?? null }]
      }
      if (item.kind === 'meal' && item.suggestionId) {
        const p = view.places[item.suggestionId]
        if (!p) return []
        return [{ id: `${di}-${ii}`, latlng: p.latlng, label: '', title: nameOf(p, lang), subtitle: `${t(item.meal === 'lunch' ? 'planner.plan.lunch' : 'planner.plan.dinner')} · ${item.start}`, kind: 'meal', day: di + 1 }]
      }
      return []
    })
  })
  if (stops.length === 0) return null
  const days = [...new Set(stops.map((s) => s.day))]
  const shown = day === null ? stops.map((s) => ({ ...s, label: String(s.day) })) : stops
  return (
    <Card className="p-5">
      <CardTitle icon={<MapIcon />}>{t('map.title')}</CardTitle>
      <DayChips days={days} value={day} onChange={setDay} />
      <TravelMap stops={shown} activeDay={day} height={360} />
    </Card>
  )
}

export function PlanPage() {
  const { id = '' } = useParams()
  const { t } = useI18n()
  const q = usePlan(id)
  if (q.isLoading) return <Container className="py-16"><LoadingState /></Container>
  if (q.isError || !q.data)
    return (
      <Container className="py-16">
        <ErrorState message={q.error instanceof Error ? q.error.message : t('planner.err.load')} onRetry={() => void q.refetch()} />
      </Container>
    )
  return <PlanBody view={q.data} />
}

