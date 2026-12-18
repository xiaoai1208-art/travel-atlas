import { Briefcase, CalendarDays, Earth, Plane, Plus } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { ButtonLink } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { StatTile } from '../components/ui/StatTile'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { useCountryMedia } from '../features/explore/queries'
import { TripCard } from '../features/trips/TripCard'
import { tripCountdown, tripPhase } from '../features/trips/phase'
import type { TripPhase } from '../features/trips/phase'
import { useTrips } from '../features/trips/queries'
import type { TripSummary } from '../features/trips/types'
import { useI18n } from '../i18n/I18nProvider'
import { useLocalizedTripText } from '../features/trips/useLocalized'
import type { MessageKey } from '../i18n/zh'
import { countryParam, tripCountries } from '../features/trips/countries'

const SECTIONS: Array<{ phase: TripPhase; title: MessageKey }> = [
  { phase: 'ongoing', title: 'trips.section.ongoing' },
  { phase: 'planning', title: 'trips.section.upcoming' },
  { phase: 'completed', title: 'trips.section.completed' },
]

function Summary({ trips }: { trips: TripSummary[] }) {
  const { t } = useI18n()
  const countries = new Set(trips.flatMap((x) => tripCountries(x))).size
  const days = trips.reduce((s, x) => s + x.dayCount, 0)
  const next = trips.filter((x) => tripPhase(x) !== 'completed').sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
  const cd = next ? tripCountdown(next) : null
  const nextName = useLocalizedTripText(next?.name ?? '', next?.destinationName ?? '', countryParam(next)).name
  return (
    <div className="mb-6 grid grid-cols-2 gap-2.5 md:grid-cols-4">
      <StatTile label={t('trips.stat.trips')} value={<span className="inline-flex items-center gap-1"><Briefcase className="size-3.5" />{trips.length}</span>} />
      <StatTile label={t('trips.stat.countries')} value={<span className="inline-flex items-center gap-1"><Earth className="size-3.5" />{countries}</span>} />
      <StatTile label={t('trips.stat.days')} value={<span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" />{t('trip.days', { n: days })}</span>} />
      <StatTile
        label={t('trips.stat.next')}
        emphasis={!!next}
        value={next && cd ? <span className="inline-flex items-center gap-1"><Plane className="size-3.5" />{t(cd.key, { n: cd.n, total: cd.total ?? 0 })}</span> : t('trips.stat.noNext')}
        hint={next ? nextName : undefined}
      />
    </div>
  )
}

export function TripsPage() {
  const { t } = useI18n()
  const trips = useTrips()
  const media = useCountryMedia()
  const newButton = (
    <ButtonLink to="/trips/new" icon={<Plus className="size-4" />}>
      {t('trip.new')}
    </ButtonLink>
  )

  return (
    <Container>
      <PageHeader eyebrow={t('nav.trips')} eyebrowIcon={<Briefcase />} title={t('nav.trips')} description={t('trips.description')} actions={newButton} />
      {trips.isPending ? (
        <LoadingState />
      ) : trips.isError ? (
        <ErrorState message={trips.error.message} onRetry={() => trips.refetch()} />
      ) : trips.data.length === 0 ? (
        <Card>
          <EmptyState icon={<Briefcase />} title={t('trip.emptyTitle')} description={t('trip.emptyBody')} action={newButton} />
        </Card>
      ) : (
        <>
          <Summary trips={trips.data} />
          {SECTIONS.map(({ phase, title }) => {
            const list = trips.data
              .filter((x) => tripPhase(x) === phase)
              .sort((a, b) => (phase === 'completed' ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate)))
            if (list.length === 0) return null
            return (
              <section key={phase} className="mb-8">
                <h2 className="mb-3 text-sm font-bold text-ink-soft">
                  {t(title)} <span className="font-normal text-muted">· {list.length}</span>
                </h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {list.map((trip) => (
                    <TripCard key={trip.id} trip={trip} landmark={trip.countryCode ? media.data?.landmarks[trip.countryCode] : undefined} />
                  ))}
                </div>
              </section>
            )
          })}
        </>
      )}
    </Container>
  )
}
