import { ListChecks } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { ButtonLink } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { ChecklistView } from '../features/checklist/ChecklistView'
import { TripPicker, useSelectedTrip } from '../features/trips/TripPicker'
import { ReadOnly } from '../components/ui/ReadOnly'
import { useI18n } from '../i18n/I18nProvider'

export function ChecklistPage() {
  const { t } = useI18n()
  const { trips, selected, select } = useSelectedTrip()
  return (
    <Container className="pb-16">
      <PageHeader eyebrow={t('nav.checklist')} eyebrowIcon={<ListChecks />} title={t('nav.checklist')} description={t('checklist.description')} />
      {trips.isPending ? (
        <LoadingState />
      ) : trips.isError ? (
        <ErrorState message={trips.error.message} onRetry={() => void trips.refetch()} />
      ) : !selected ? (
        <Card>
          <EmptyState icon={<ListChecks />} title={t('budget.noTrips')} description={t('checklist.noTripsBody')} action={<ButtonLink to="/trips/new">{t('trip.new')}</ButtonLink>} />
        </Card>
      ) : (
        <>
          <div className="mb-5">
            <TripPicker trips={trips.data} value={selected.id} onChange={select} />
          </div>
          <ReadOnly when={selected.role === 'viewer'}>
            <ChecklistView key={selected.id} tripId={selected.id} />
          </ReadOnly>
        </>
      )}
    </Container>
  )
}
