import { BookImage, Camera } from 'lucide-react'
import { ButtonLink } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { ErrorState, LoadingState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import { formatDate } from '../../lib/format'
import { useMemories } from './queries'

export function MemoriesTabCard({ tripId }: { tripId: string }) {
  const { t, lang } = useI18n()
  const q = useMemories()
  const list = (q.data ?? []).filter((m) => m.tripId === tripId)
  const photos = list.flatMap((m) => m.photos).slice(0, 8)
  return (
    <Card className="p-5">
      <CardTitle
        icon={<Camera />}
        actions={
          list.length > 0 ? (
            <ButtonLink to={`/trips/${tripId}/memory-book`} size="sm" variant="secondary" icon={<BookImage className="size-3.5" />}>
              {t('memoryBook.open')}
            </ButtonLink>
          ) : undefined
        }
      >
        {t('trip.tab.memories')}
      </CardTitle>
      <p className="-mt-2 mb-3 text-xs text-muted">{t('memories.private')}</p>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : list.length === 0 ? (
        <p className="text-sm text-ink-soft">{t('memories.emptyTrip')}</p>
      ) : (
        <>
          {photos.length > 0 && (
            <ul className="mb-3 grid grid-cols-4 gap-1.5 sm:grid-cols-8">
              {photos.map((p) => (
                <li key={p.id}>
                  <img src={p.url} alt={p.caption || ''} loading="lazy" className="aspect-square w-full rounded-md object-cover" />
                </li>
              ))}
            </ul>
          )}
          <ul className="divide-y divide-line text-sm">
            {list.slice(0, 5).map((m) => (
              <li key={m.id} className="flex justify-between gap-3 py-1.5">
                <span className="truncate font-bold text-ink">{m.title}</span>
                <span className="shrink-0 text-xs text-ink-soft">{m.date ? formatDate(m.date, lang) : ''}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}
