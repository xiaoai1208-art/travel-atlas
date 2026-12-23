import { RouteStrip } from '../features/trips/RouteStrip'
import { Link, useParams, useSearchParams } from 'react-router'
import { ArrowLeft, BookOpen, CalendarRange, Compass, ExternalLink, Images, ListChecks, Pencil, Users } from 'lucide-react'
import { useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Button, ButtonLink } from '../components/ui/Button'
import { ReadOnly } from '../components/ui/ReadOnly'
import { SharePanel, roleLabel } from '../features/trips/SharePanel'
import { useTripMembers } from '../features/trips/members'
import { Card, CardTitle } from '../components/ui/Card'
import { StatTile } from '../components/ui/StatTile'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { Tabs } from '../components/ui/Tabs'
import { CountryIntro } from '../features/explore/CountryIntro'
import { WeatherCard } from '../features/explore/WeatherCard'
import { useCountry } from '../features/explore/queries'
import { BudgetTabCard } from '../features/budget/BudgetView'
import { ChecklistTabCard } from '../features/checklist/ChecklistView'
import { MemoriesTabCard } from '../features/memories/MemoriesTabCard'
import { ItineraryTab, NotesTab } from '../features/trips/ItineraryTab'
import { TripPlaces, usePrefetchTripArea } from '../features/trips/TripPlaces'
import { TransportTab } from '../features/trips/TransportTab'
import { ExportTab } from '../features/trips/ExportTab'
import { TripMapTab } from '../features/trips/TripMapTab'
import { phaseLabel, tripPhase } from '../features/trips/phase'
import { useTrip } from '../features/trips/queries'
import { useBudget } from '../features/budget/queries'
import { ClimateCard } from '../features/guides/ClimateCard'
import { OtherCities } from '../features/guides/HandbookEssentials'
import { EssentialsCard } from '../features/guides/EssentialsCard'
import { TipsCard } from '../features/guides/TipsCard'
import { useClimate, useTimeZone, useEssentials } from '../features/guides/queries'
import { guideTips, tripMonths } from '../features/guides/tips'
import { guideUrl, monthsLabel } from './GuidePage'
import { localizeNotes } from '../features/trips/localize'
import { useLocalizedTripText } from '../features/trips/useLocalized'
import type { TripDetail } from '../features/trips/types'
import { useI18n } from '../i18n/I18nProvider'
import type { MessageKey } from '../i18n/zh'
import { ApiError } from '../lib/api'
import { cn } from '../lib/cn'
import { formatDateRange, formatMoney } from '../lib/format'
import { NotFoundPage } from './NotFoundPage'
import { countryParam, tripCountries } from '../features/trips/countries'
import { CountryChips } from '../features/trips/CountryChips'

const tabs = ['overview', 'itinerary', 'map', 'places', 'food', 'stay', 'transport', 'budget', 'checklist', 'guide', 'memories', 'notes', 'export'] as const
type Tab = (typeof tabs)[number]

const tabLabel: Record<Tab, MessageKey> = {
  overview: 'trip.tab.overview',
  itinerary: 'trip.tab.itinerary',
  map: 'trip.tab.map',
  places: 'trip.tab.places',
  guide: 'trip.tab.guide',
  food: 'trip.tab.food',
  stay: 'trip.tab.stay',
  transport: 'trip.tab.transport',
  budget: 'trip.tab.budget',
  checklist: 'trip.tab.checklist',
  memories: 'trip.tab.memories',
  notes: 'trip.tab.notes',
  export: 'trip.tab.export',
}

/** Twelve-plus tabs are too many at once: four groups that follow a trip from planning to memories. */
const groups = [
  { key: 'plan', label: 'trip.group.plan', hint: 'trip.group.planHint', icon: CalendarRange, tabs: ['overview', 'itinerary', 'map'] },
  { key: 'explore', label: 'trip.group.explore', hint: 'trip.group.exploreHint', icon: Compass, tabs: ['places', 'food', 'stay', 'transport'] },
  { key: 'prepare', label: 'trip.group.prepare', hint: 'trip.group.prepareHint', icon: ListChecks, tabs: ['budget', 'checklist', 'guide'] },
  { key: 'review', label: 'trip.group.review', hint: 'trip.group.reviewHint', icon: Images, tabs: ['memories', 'notes', 'export'] },
] as const satisfies ReadonlyArray<{ key: string; label: MessageKey; hint: MessageKey; icon: LucideIcon; tabs: readonly Tab[] }>

function GroupNav({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  const { t } = useI18n()
  const current = groups.find((g) => (g.tabs as readonly Tab[]).includes(tab)) ?? groups[0]
  return (
    <nav aria-label={t('trip.tabs')} className="mb-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {groups.map((g) => {
          const active = g.key === current.key
          return (
            <button
              key={g.key}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(g.tabs[0] as Tab)}
              className={cn(
                'flex min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors',
                active ? 'border-sage-500 bg-sage-500 text-white shadow-button' : 'border-line bg-surface text-ink hover:border-sage-200 hover:bg-sage-50',
              )}
            >
              <g.icon className={cn('size-5 shrink-0', active ? 'text-white' : 'text-sage-500')} aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-bold">{t(g.label)}</span>
                <span className={cn('block truncate text-[11px]', active ? 'text-white/85' : 'text-ink-soft')}>{t(g.hint)}</span>
              </span>
            </button>
          )
        })}
      </div>
      <div className="mt-3">
        <Tabs items={(current.tabs as readonly Tab[]).map((k) => ({ key: k, label: t(tabLabel[k]) }))} value={tab} onChange={onChange} ariaLabel={t(current.label)} />
      </div>
    </nav>
  )
}

function TripHeading({ trip }: { trip: TripDetail }) {
  const { t, lang } = useI18n()
  const text = useLocalizedTripText(trip.name, trip.destinationName, countryParam(trip))
  return (
    <>
      <h1 className="text-3xl font-normal text-ink">{text.name}</h1>
      <p className="mt-1 text-sm text-ink-soft">
        {text.destination} · {formatDateRange(trip.startDate, trip.endDate, lang)} · {t('trip.people', { n: trip.travellers })}
      </p>
      {tripCountries(trip).length > 1 && <CountryChips codes={tripCountries(trip)} className="mt-2" />}
    </>
  )
}

function Overview({ trip }: { trip: TripDetail }) {
  const { t, lang } = useI18n()
  const text = useLocalizedTripText(trip.name, trip.destinationName, countryParam(trip))
  const budget = useBudget(trip.id)
  const activities = trip.days.reduce((s, d) => s + d.activities.length, 0)
  const planned = trip.days.reduce(
    (s, d) => s + d.activities.reduce((x, a) => x + (a.cost !== null && (a.costCurrency ?? trip.currency) === trip.currency ? a.cost : 0), 0),
    0,
  )
  return (
    <Card className="p-5">
      <CardTitle icon={<Compass />}>{t('trip.overviewTitle')}</CardTitle>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        <StatTile label={t('trip.destination')} value={text.destination} />
        <StatTile label={t('trip.dates')} value={formatDateRange(trip.startDate, trip.endDate, lang)} />
        <StatTile label={t('trip.length')} value={t('trip.days', { n: trip.days.length })} />
        <StatTile label={t('trip.travellers')} value={trip.travellers} />
        <StatTile label={t('trip.activityCount')} value={activities} />
        <StatTile label={t('trip.budget')} value={trip.budget !== null ? formatMoney(trip.budget, trip.currency, lang) : t('trip.noBudget')} />
        <StatTile
          label={t('trip.spent')}
          value={budget.data ? formatMoney(budget.data.actualTotal, trip.currency, lang) : '…'}
          hint={
            budget.data?.remaining != null
              ? t('trip.remainingHint', { amount: formatMoney(budget.data.remaining, trip.currency, lang) })
              : planned > 0
                ? t('trip.plannedActivityCostShort', { amount: formatMoney(planned, trip.currency, lang) })
                : undefined
          }
        />
        <StatTile label={t('trip.perPerson')} value={trip.budget !== null ? formatMoney(trip.budget / trip.travellers, trip.currency, lang) : '—'} />
      </div>
      <RouteStrip trip={trip} />
      {trip.notes && (
        <div className="mt-4">
          <div className="mb-1 text-[11px] font-bold text-ink-soft">{t('trip.tab.notes')}</div>
          <p className="line-clamp-4 text-sm whitespace-pre-line text-ink">{localizeNotes(trip.notes, lang)}</p>
        </div>
      )}
    </Card>
  )
}

function Guide({ trip }: { trip: TripDetail }) {
  const { t } = useI18n()
  const codes = tripCountries(trip)
  const [picked, setPicked] = useState<string | null>(null)
  const code = picked && codes.includes(picked) ? picked : (codes[0] ?? null)
  if (!code) {
    return (
      <Card>
        <EmptyState icon={<BookOpen />} title={t('trip.guideNoCountry')} description={t('trip.guideNoCountryBody')} action={<ButtonLink to={`/trips/${trip.id}/edit`}>{t('trip.edit')}</ButtonLink>} />
      </Card>
    )
  }
  return (
    <div className="space-y-5">
      {/* A trip across borders: one guide per country. */}
      {codes.length > 1 && <CountryChips codes={codes} value={code} onChange={setPicked} />}
      <CountryGuide key={code} trip={trip} code={code} />
    </div>
  )
}

function CountryGuide({ trip, code }: { trip: TripDetail; code: string }) {
  const { t, lang } = useI18n()
  const country = useCountry(code)
  const text = useLocalizedTripText(trip.name, trip.destinationName, countryParam(trip))
  const capital = country.data?.media?.capital
  // The trip's own place is in its main country; for the others, the capital stands in.
  const own = code === trip.countryCode ? trip.latlng : null
  const latlng = own ?? capital?.latlng ?? null
  const climate = useClimate(latlng)
  const zone = useTimeZone(latlng)
  const essentials = useEssentials(code)
  const months = tripMonths(trip.startDate, trip.endDate)
  const place = own ? text.destination.split(' · ')[0]! : ((lang === 'zh' ? capital?.nameZh : capital?.nameEn) ?? text.destination)
  const tips = guideTips((climate.data?.months ?? []).filter((m) => months.includes(m.month)), essentials.data)
  return (
    <div className="space-y-5">
      {country.data && <EssentialsCard country={country.data.country} timeZone={zone.isPending ? undefined : (zone.data ?? climate.data?.timezone ?? null)} />}
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <ClimateCard latlng={latlng} placeName={place} selected={months} />
          {/* Multi-city trips: the other cities' weather in the same months (not just the first city's). */}
          <OtherCities trip={trip} months={months} />
        </div>
        <div className="lg:col-span-2">
          <TipsCard tips={tips} monthsLabel={monthsLabel(months, lang)} tripId={trip.id} />
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <CountryIntro code={code} />
        </div>
        <div className="lg:col-span-2">
          <WeatherCard latlng={latlng} placeName={place} />
        </div>
      </div>
      <p className="text-xs text-ink-soft">
        <Link to={guideUrl(code, own ? { name: place, latlng: own } : null, months)} className="font-bold underline">
          {t('trip.guideMore')}
        </Link>
      </p>
    </div>
  )
}

export function TripWorkspacePage() {
  const { id = '' } = useParams()
  const { t, lang } = useI18n()
  const [params, setParams] = useSearchParams()
  const q = useTrip(id)
  const members = useTripMembers(q.data ? id : undefined)
  const role = members.data?.myRole ?? null
  const viewer = role === 'viewer'
  const [sharing, setSharing] = useState(false)
  usePrefetchTripArea(q.data)
  const tab = (tabs as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'overview'

  if (q.isError && q.error instanceof ApiError && q.error.status === 404) return <NotFoundPage />

  return (
    <Container className="pt-8">
      <Link to="/trips" className="mb-4 inline-flex items-center gap-1 text-[13px] font-bold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> {t('nav.trips')}
      </Link>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : (
        <>
          <Card className="mb-5 flex flex-col gap-3 p-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <TripHeading trip={q.data} />
            </div>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                <span className="rounded-full bg-sage-100 px-2.5 py-0.5 text-[11px] font-bold text-forest-700">{t(phaseLabel[tripPhase(q.data)])}</span>
                {role && role !== 'owner' && (
                  <span className="rounded-full border border-line px-2.5 py-0.5 text-[11px] font-bold text-ink-soft">{t(roleLabel[role])}</span>
                )}
                <Button variant="secondary" size="sm" icon={<Users className="size-3.5" />} onClick={() => setSharing(true)}>
                  {members.data && members.data.members.length > 1 ? t('share.buttonCount', { n: members.data.members.length }) : t('share.button')}
                </Button>
                {!viewer && (
                  <ButtonLink to={`/trips/${q.data.id}/edit`} variant="secondary" size="sm" icon={<Pencil className="size-3.5" />}>
                    {t('trip.edit')}
                  </ButtonLink>
                )}
              </div>
              <div className="text-right">
                <div className="text-[11px] text-ink-soft">{t('trip.budget')}</div>
                <div className="text-lg font-bold text-forest-700">{q.data.budget !== null ? formatMoney(q.data.budget, q.data.currency, lang) : t('trip.noBudget')}</div>
              </div>
            </div>
          </Card>

          <GroupNav tab={tab} onChange={(k) => setParams({ tab: k }, { replace: true })} />

          {sharing && <SharePanel tripId={q.data.id} tripName={q.data.name} onClose={() => setSharing(false)} />}
          {tab === 'overview' && <Overview trip={q.data} />}
          {tab === 'itinerary' && (
            <ReadOnly when={viewer}>
              <ItineraryTab trip={q.data} />
            </ReadOnly>
          )}
          {tab === 'map' && <TripMapTab trip={q.data} />}
          {tab === 'guide' && (
            <ReadOnly when={viewer}>
              <Guide trip={q.data} />
            </ReadOnly>
          )}
          {tab === 'notes' && (
            <ReadOnly when={viewer}>
              <NotesTab trip={q.data} />
            </ReadOnly>
          )}
          {tab === 'budget' && (
            <div className="space-y-3">
              <ReadOnly when={viewer}>
                <BudgetTabCard tripId={q.data.id} />
              </ReadOnly>
              <ButtonLink to={`/budget?trip=${q.data.id}`} icon={<ExternalLink className="size-4" />}>
                {t('trip.openFullPage')}
              </ButtonLink>
            </div>
          )}
          {tab === 'memories' && (
            <div className="space-y-3">
              <MemoriesTabCard tripId={q.data.id} />
              <ButtonLink to={`/memories?trip=${q.data.id}`} icon={<ExternalLink className="size-4" />}>
                {t('trip.openFullPage')}
              </ButtonLink>
            </div>
          )}
          {tab === 'checklist' && (
            <div className="space-y-3">
              <ReadOnly when={viewer}>
                <ChecklistTabCard tripId={q.data.id} />
              </ReadOnly>
              <ButtonLink to={`/checklist?trip=${q.data.id}`} icon={<ExternalLink className="size-4" />}>
                {t('trip.openFullPage')}
              </ButtonLink>
            </div>
          )}
          {(tab === 'places' || tab === 'food' || tab === 'stay') && (
            <ReadOnly when={viewer}>
              <TripPlaces key={tab} trip={q.data} mode={tab} />
            </ReadOnly>
          )}
          {tab === 'transport' && <TransportTab trip={q.data} />}
          {tab === 'export' && <ExportTab trip={q.data} />}
        </>
      )}
    </Container>
  )
}
