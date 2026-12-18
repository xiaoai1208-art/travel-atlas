import { Link } from 'react-router'
import { CalendarDays, FileText, Languages, ListChecks, MapPin, Printer } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { ButtonLink } from '../components/ui/Button'
import { Card, CardTitle } from '../components/ui/Card'
import { Flag } from '../components/ui/Flag'
import { PageHeader } from '../components/ui/PageHeader'
import { SmartImage } from '../components/ui/SmartImage'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { useCountryMedia } from '../features/explore/queries'
import type { LandmarkProfile } from '../features/explore/types'
import { phaseLabel, tripPhase } from '../features/trips/phase'
import { useTrips } from '../features/trips/queries'
import type { TripSummary } from '../features/trips/types'
import { useLocalizedTripText } from '../features/trips/useLocalized'
import { useI18n } from '../i18n/I18nProvider'
import type { MessageKey } from '../i18n/zh'
import { formatDateRange } from '../lib/format'
import { countryParam } from '../features/trips/countries'

function HandbookCard({ trip, landmark }: { trip: TripSummary; landmark: LandmarkProfile | undefined }) {
  const { t, lang } = useI18n()
  const text = useLocalizedTripText(trip.name, trip.destinationName, countryParam(trip))
  const empty = trip.activityCount === 0
  return (
    <li className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <Link to={`/trips/${trip.id}/handbook`} className="block">
        <SmartImage
          variant="card"
          image={landmark?.image ?? null}
          alt={text.destination}
          fallback={trip.countryCode ? <Flag code={trip.countryCode} className="!h-10 !w-14" /> : <MapPin className="size-6" />}
        />
      </Link>
      <div className="p-4">
        <span className="rounded-full bg-sage-100 px-2.5 py-0.5 text-[11px] font-bold text-forest-700">{t(phaseLabel[tripPhase(trip)])}</span>
        <h3 className="mt-2 text-lg font-medium text-ink">{text.name}</h3>
        <p className="mt-1 flex items-center gap-1 text-xs text-ink-soft">
          <CalendarDays className="size-3.5" aria-hidden /> {formatDateRange(trip.startDate, trip.endDate, lang)} · {t('trip.days', { n: trip.dayCount })}
        </p>
        <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-soft">
          <ListChecks className="size-3.5" aria-hidden /> {t('handbooks.activities', { n: trip.activityCount })}
        </p>
        {empty ? (
          <p className="mt-3 text-xs text-ink-soft">
            {t('handbooks.emptyTrip')}{' '}
            <Link to={`/trips/${trip.id}?tab=itinerary`} className="font-bold underline">
              {t('handbooks.addPlans')}
            </Link>
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            <ButtonLink to={`/trips/${trip.id}/handbook?lang=zh`} size="sm" icon={<FileText className="size-3.5" />}>
              中文手册
            </ButtonLink>
            <ButtonLink to={`/trips/${trip.id}/handbook?lang=en`} size="sm" variant="secondary" icon={<Languages className="size-3.5" />}>
              English
            </ButtonLink>
          </div>
        )}
      </div>
    </li>
  )
}

const INSIDE: MessageKey[] = ['handbooks.inside.cover', 'handbooks.inside.overview', 'handbooks.inside.essentials', 'handbooks.inside.days', 'handbooks.inside.prep', 'handbooks.inside.credits']

/** Every trip's printable handbook in one place, in Chinese or English. */
export function HandbooksPage() {
  const { t } = useI18n()
  const trips = useTrips()
  const media = useCountryMedia()
  const order = { ongoing: 0, planning: 1, completed: 2 } as const
  const list = [...(trips.data ?? [])].sort((a, b) => order[tripPhase(a)] - order[tripPhase(b)] || a.startDate.localeCompare(b.startDate))
  return (
    <Container>
      <PageHeader eyebrow={t('nav.handbook')} eyebrowIcon={<FileText />} title={t('handbooks.title')} description={t('handbook.description')} />
      {trips.isPending ? (
        <LoadingState />
      ) : trips.isError ? (
        <ErrorState message={trips.error.message} onRetry={() => trips.refetch()} />
      ) : list.length === 0 ? (
        <Card>
          <EmptyState icon={<FileText />} title={t('handbooks.noTrips')} description={t('handbooks.noTripsBody')} action={<ButtonLink to="/trips/new">{t('handbooks.newTrip')}</ButtonLink>} />
        </Card>
      ) : (
        <ul className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((trip) => (
            <HandbookCard key={trip.id} trip={trip} landmark={trip.countryCode ? media.data?.landmarks[trip.countryCode] : undefined} />
          ))}
        </ul>
      )}
      <Card className="p-5">
        <CardTitle icon={<Printer />}>{t('handbooks.insideTitle')}</CardTitle>
        <ol className="grid gap-2 text-sm text-ink-soft sm:grid-cols-2 lg:grid-cols-3">
          {INSIDE.map((k, i) => (
            <li key={k} className="flex gap-2.5 rounded-xl bg-sage-50 px-3.5 py-2.5">
              <span className="font-display text-base font-bold text-sage-500">{String(i + 1).padStart(2, '0')}</span>
              <span>{t(k)}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[11px] text-muted">{t('handbooks.howTo')}</p>
      </Card>
    </Container>
  )
}
