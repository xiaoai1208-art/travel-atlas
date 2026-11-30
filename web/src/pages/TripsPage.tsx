import { Briefcase, Plus } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { ButtonLink } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { useCountryMedia } from '../features/explore/queries'
import { TripCard } from '../features/trips/TripCard'
import { useTrips } from '../features/trips/queries'
import { useT } from '../i18n/I18nProvider'

export function TripsPage() {
  const t = useT()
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
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {trips.data.map((trip) => (
            <TripCard key={trip.id} trip={trip} landmark={trip.countryCode ? media.data?.landmarks[trip.countryCode] : undefined} />
          ))}
        </div>
      )}
    </Container>
  )
}
