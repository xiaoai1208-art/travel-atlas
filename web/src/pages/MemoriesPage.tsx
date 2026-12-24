import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Camera, Plus } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Card, CardTitle } from '../components/ui/Card'
import { SelectField } from '../components/ui/Field'
import { PageHeader } from '../components/ui/PageHeader'
import { ErrorState, LoadingState } from '../components/ui/States'
import { Tabs } from '../components/ui/Tabs'
import { ArchiveOverview } from '../features/memories/ArchiveOverview'
import { MemoryDetail } from '../features/memories/MemoryDetail'
import { MemoryForm } from '../features/memories/MemoryForm'
import { MemoryCard } from '../features/memories/MemoryGrid'
import { useMemories } from '../features/memories/queries'
import { useTrips } from '../features/trips/queries'
import { useI18n } from '../i18n/I18nProvider'
import { TripOption } from '../features/trips/TripPicker'
import { todayIso } from '../lib/format'

const NONE = 'none'

export function MemoriesPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'history' ? 'history' : 'memories'
  const trips = useTrips()
  const memories = useMemories()
  const [open, setOpen] = useState<string | null>(null)
  const list = trips.data ?? []
  const unassigned = (memories.data ?? []).filter((m) => !m.tripId)
  const wanted = params.get('trip')
  // Default: the most recent trip that has started (memories are usually about the past).
  const fallback = [...list].filter((x) => x.startDate <= todayIso()).sort((a, b) => b.startDate.localeCompare(a.startDate))[0] ?? list[0]
  const tripId = wanted === NONE ? NONE : (list.find((x) => x.id === wanted)?.id ?? fallback?.id ?? (unassigned.length ? NONE : null))

  useEffect(() => {
    if (view === 'memories' && tripId && tripId !== wanted) setParams({ trip: tripId }, { replace: true })
  }, [tripId, wanted, view, setParams])

  const shown = (memories.data ?? []).filter((m) => (tripId === NONE ? !m.tripId : m.tripId === tripId))
  const openMemory = shown.find((m) => m.id === open)

  return (
    <Container className="pb-16">
      <PageHeader eyebrow={t('nav.memories')} eyebrowIcon={<Camera />} title={t('nav.memories')} description={t('memories.description')} />
      <Tabs
        ariaLabel={t('memories.views')}
        value={view}
        onChange={(v) => setParams(v === 'history' ? { view: 'history' } : tripId ? { trip: tripId } : {}, { replace: true })}
        items={[
          { key: 'memories', label: t('memories.tab.memories') },
          { key: 'history', label: t('memories.tab.history') },
        ]}
      />
      {view === 'history' ? (
        <ArchiveOverview />
      ) : trips.isPending || memories.isPending ? (
        <LoadingState />
      ) : trips.isError || memories.isError ? (
        <ErrorState message={(trips.error ?? memories.error)?.message ?? ''} onRetry={() => void Promise.all([trips.refetch(), memories.refetch()])} />
      ) : (
        <div className="space-y-5">
          <SelectField
            label={t('budget.chooseTrip')}
            value={tripId ?? ''}
            onChange={(e) => {
              setOpen(null)
              setParams({ trip: e.target.value }, { replace: true })
            }}
            wrapperClassName="max-w-xs"
          >
            {list.map((x) => (
              <TripOption key={x.id} trip={x} />
            ))}
            <option value={NONE}>{t('memories.noTripOption', { n: unassigned.length })}</option>
          </SelectField>

          <Card className="p-5">
            <CardTitle icon={<Plus />}>{t('memories.addTitle')}</CardTitle>
            <p className="-mt-2 mb-3 text-xs text-muted">{t('memories.private')}</p>
            <MemoryForm key={tripId ?? 'x'} tripId={tripId === NONE ? null : tripId} />
          </Card>

          {openMemory && <MemoryDetail key={openMemory.id} memory={openMemory} trips={list} onClose={() => setOpen(null)} />}

          {shown.length === 0 ? (
            <p className="rounded-card border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-soft">{t('memories.empty')}</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((m) => (
                <MemoryCard
                  key={m.id}
                  memory={m}
                  active={m.id === open}
                  onOpen={() => {
                    setOpen(m.id === open ? null : m.id)
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </Container>
  )
}
