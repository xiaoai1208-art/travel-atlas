import { Link, useParams, useSearchParams } from 'react-router'
import { ArrowLeft, BookOpen, Compass, ExternalLink, Pencil } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { ButtonLink } from '../components/ui/Button'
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
import { TripPlaces } from '../features/trips/TripPlaces'
import { TransportTab } from '../features/trips/TransportTab'
import { ExportTab } from '../features/trips/ExportTab'
import { phaseLabel, tripPhase } from '../features/trips/phase'
import { useTrip } from '../features/trips/queries'
import type { TripDetail } from '../features/trips/types'
import { useI18n } from '../i18n/I18nProvider'
import type { MessageKey } from '../i18n/zh'
import { ApiError } from '../lib/api'
import { formatMoney } from '../lib/format'
import { NotFoundPage } from './NotFoundPage'

const tabs = ['overview', 'itinerary', 'places', 'guide', 'food', 'stay', 'transport', 'budget', 'checklist', 'memories', 'notes', 'export'] as const
type Tab = (typeof tabs)[number]

const tabLabel: Record<Tab, MessageKey> = {
  overview: 'trip.tab.overview',
  itinerary: 'trip.tab.itinerary',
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


function Overview({ trip }: { trip: TripDetail }) {
  const { t, lang } = useI18n()
  const activities = trip.days.reduce((s, d) => s + d.activities.length, 0)
  const planned = trip.days.reduce(
    (s, d) => s + d.activities.reduce((x, a) => x + (a.cost !== null && (a.costCurrency ?? trip.currency) === trip.currency ? a.cost : 0), 0),
    0,
  )
  return (
    <Card className="p-5">
      <CardTitle icon={<Compass />}>{t('trip.overviewTitle')}</CardTitle>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        <StatTile label={t('trip.destination')} value={trip.destinationName} />
        <StatTile label={t('trip.dates')} value={`${trip.startDate} → ${trip.endDate}`} />
        <StatTile label={t('trip.length')} value={t('trip.days', { n: trip.days.length })} />
        <StatTile label={t('trip.travellers')} value={trip.travellers} />
        <StatTile label={t('trip.activityCount')} value={activities} />
        <StatTile label={t('trip.budget')} value={trip.budget !== null ? formatMoney(trip.budget, trip.currency, lang) : t('trip.noBudget')} />
        <StatTile label={t('trip.plannedActivityCost')} value={formatMoney(planned, trip.currency, lang)} hint={t('trip.plannedActivityCostHint')} />
        <StatTile label={t('trip.perPerson')} value={trip.budget !== null ? formatMoney(trip.budget / trip.travellers, trip.currency, lang) : '—'} />
      </div>
      {trip.notes && (
        <div className="mt-4">
          <div className="mb-1 text-[11px] font-bold text-ink-soft">{t('trip.tab.notes')}</div>
          <p className="line-clamp-4 text-sm whitespace-pre-line text-ink">{trip.notes}</p>
        </div>
      )}
    </Card>
  )
}

function Guide({ trip }: { trip: TripDetail }) {
  const { t, lang } = useI18n()
  const country = useCountry(trip.countryCode ?? '')
  if (!trip.countryCode) {
    return (
      <Card>
        <EmptyState icon={<BookOpen />} title={t('trip.guideNoCountry')} description={t('trip.guideNoCountryBody')} action={<ButtonLink to={`/trips/${trip.id}/edit`}>{t('trip.edit')}</ButtonLink>} />
      </Card>
    )
  }
  const capital = country.data?.media?.capital
  const latlng = trip.latlng ?? capital?.latlng ?? null
  const place = trip.latlng ? (trip.cityName ?? trip.destinationName) : ((lang === 'zh' ? capital?.nameZh : capital?.nameEn) ?? trip.destinationName)
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <CountryIntro code={trip.countryCode} />
        </div>
        <div className="lg:col-span-2">
          <WeatherCard latlng={latlng} placeName={place} />
        </div>
      </div>
      <p className="text-xs text-ink-soft">
        <Link to={`/explore/country/${trip.countryCode}`} className="font-bold underline">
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
              <h1 className="text-3xl font-normal text-ink">{q.data.name}</h1>
              <p className="mt-1 text-sm text-ink-soft">
                {q.data.destinationName} · {q.data.startDate} → {q.data.endDate} · {t('trip.people', { n: q.data.travellers })}
              </p>
            </div>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <div className="flex gap-2">
                <span className="rounded-full bg-sage-100 px-2.5 py-0.5 text-[11px] font-bold text-forest-700">{t(phaseLabel[tripPhase(q.data)])}</span>
                <ButtonLink to={`/trips/${q.data.id}/edit`} variant="secondary" size="sm" icon={<Pencil className="size-3.5" />}>
                  {t('trip.edit')}
                </ButtonLink>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-ink-soft">{t('trip.budget')}</div>
                <div className="text-lg font-bold text-forest-700">{q.data.budget !== null ? formatMoney(q.data.budget, q.data.currency, lang) : t('trip.noBudget')}</div>
              </div>
            </div>
          </Card>

          <Tabs items={tabs.map((k) => ({ key: k, label: t(tabLabel[k]) }))} value={tab} onChange={(k) => setParams({ tab: k }, { replace: true })} ariaLabel={t('trip.tabs')} />

          {tab === 'overview' && <Overview trip={q.data} />}
          {tab === 'itinerary' && <ItineraryTab trip={q.data} />}
          {tab === 'guide' && <Guide trip={q.data} />}
          {tab === 'notes' && <NotesTab trip={q.data} />}
          {tab === 'budget' && (
            <div className="space-y-3">
              <BudgetTabCard tripId={q.data.id} />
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
              <ChecklistTabCard tripId={q.data.id} />
              <ButtonLink to={`/checklist?trip=${q.data.id}`} icon={<ExternalLink className="size-4" />}>
                {t('trip.openFullPage')}
              </ButtonLink>
            </div>
          )}
          {(tab === 'places' || tab === 'food' || tab === 'stay') && <TripPlaces key={tab} trip={q.data} mode={tab} />}
          {tab === 'transport' && <TransportTab trip={q.data} />}
          {tab === 'export' && <ExportTab trip={q.data} />}
        </>
      )}
    </Container>
  )
}
