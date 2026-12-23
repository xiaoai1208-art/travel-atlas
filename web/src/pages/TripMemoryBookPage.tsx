import { useParams } from 'react-router'
import { Link } from 'react-router'
import { ArrowLeft, Printer, Star } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Button } from '../components/ui/Button'
import { ErrorState, LoadingState } from '../components/ui/States'
import { useBudget } from '../features/budget/queries'
import { expenseCategoryLabel } from '../features/budget/labels'
import { useMemories } from '../features/memories/queries'
import { useTrip } from '../features/trips/queries'
import { useLocalizedTrip } from '../features/trips/useLocalized'
import { useI18n } from '../i18n/I18nProvider'
import { formatDate, formatMoney } from '../lib/format'

/**
 * The after-trip memory book: the trip's memories (photos, words, stars) in date order and what was
 * actually spent, as pages to print or save as PDF and share with the people who came along.
 */
export function TripMemoryBookPage() {
  const { id = '' } = useParams()
  const { t, lang } = useI18n()
  const q = useTrip(id)
  const trip = useLocalizedTrip(q.data)
  const memories = useMemories()
  const budget = useBudget(id)
  if (q.isPending || memories.isPending) return <LoadingState />
  if (q.isError || !trip) return <ErrorState message={q.error?.message ?? ''} onRetry={() => q.refetch()} />
  const list = (memories.data ?? []).filter((m) => m.tripId === id).sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))
  const cover = list.flatMap((m) => m.photos)[0] ?? null
  const b = budget.data
  const spent = b && b.actualTotal > 0
  return (
    <Container className="pt-8">
      <div className="no-print mx-auto mb-5 flex max-w-[210mm] flex-wrap items-center justify-between gap-3">
        <Link to={`/trips/${id}?tab=memories`} className="inline-flex items-center gap-1 text-[13px] font-bold text-ink-soft hover:text-ink">
          <ArrowLeft className="size-4" /> {trip.name}
        </Link>
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
          {t('memoryBook.print')}
        </Button>
      </div>
      <p className="no-print mx-auto mb-6 max-w-[210mm] text-xs text-ink-soft">{t('memoryBook.hint')}</p>
      <div className="handbook-pages handbook-compact">
        <section className="handbook-sheet">
          <div className="handbook-pad p-8 sm:p-12">
            {cover && <img src={cover.url} alt={cover.caption || ''} className="mb-6 max-h-[120mm] w-full rounded-xl object-cover" />}
            <div className="font-display text-[11px] font-bold tracking-[0.25em] text-sage-500 uppercase">{t('memoryBook.kicker')}</div>
            <h1 className="mt-2 font-display text-4xl font-bold text-ink">{trip.name}</h1>
            <p className="mt-2 text-sm text-ink-soft">
              {trip.destinationName} · {formatDate(trip.startDate, lang, { year: 'numeric', month: 'long', day: 'numeric' })} — {formatDate(trip.endDate, lang, { month: 'long', day: 'numeric' })} ·{' '}
              {t('trip.people', { n: trip.travellers })}
            </p>
            {list.length === 0 && <p className="mt-8 text-sm text-muted">{t('memoryBook.empty')}</p>}
          </div>
        </section>
        {list.map((m) => (
          <section key={m.id} className="handbook-sheet handbook-day">
            <div className="handbook-pad p-8 sm:p-12">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-2xl font-bold text-ink">{m.title}</h2>
                <span className="shrink-0 text-sm text-ink-soft">{m.date ? formatDate(m.date, lang, { month: 'long', day: 'numeric', weekday: 'short' }) : ''}</span>
              </div>
              {m.rating !== null && (
                <div className="mt-1 flex gap-0.5 text-amber-500" aria-label={t('memoryBook.rating', { n: m.rating })}>
                  {Array.from({ length: 5 }, (_, i) => (
                    <Star key={i} className={i < m.rating! ? 'size-4 fill-current' : 'size-4 opacity-30'} aria-hidden />
                  ))}
                </div>
              )}
              {m.body && <p className="mt-3 text-sm leading-relaxed whitespace-pre-line text-ink">{m.body}</p>}
              {m.photos.length > 0 && (
                <div className="mt-4 grid grid-cols-2 gap-2">
                  {m.photos.map((p) => (
                    <figure key={p.id} className="handbook-avoid">
                      <img src={p.url} alt={p.caption || ''} className="aspect-[4/3] w-full rounded-lg object-cover" />
                      {p.caption && <figcaption className="mt-0.5 text-[11px] text-ink-soft">{p.caption}</figcaption>}
                    </figure>
                  ))}
                </div>
              )}
            </div>
          </section>
        ))}
        {spent && (
          <section className="handbook-sheet handbook-day">
            <div className="handbook-pad p-8 sm:p-12">
              <h2 className="font-display text-2xl font-bold text-ink">{t('memoryBook.spentTitle')}</h2>
              <p className="mt-2 text-sm text-ink">
                {t('memoryBook.spentLine', { total: formatMoney(b.actualTotal, b.currency, lang), each: formatMoney(b.perPerson, b.currency, lang), n: b.travellers })}
              </p>
              <ul className="mt-3 space-y-1 text-sm">
                {b.byCategory
                  .filter((c) => c.actual > 0)
                  .map((c) => (
                    <li key={c.category} className="flex justify-between border-b border-line py-1">
                      <span>{t(expenseCategoryLabel[c.category])}</span>
                      <span className="font-bold">{formatMoney(c.actual, b.currency, lang)}</span>
                    </li>
                  ))}
              </ul>
              {b.settlement && b.settlement.transfers.length > 0 && (
                <p className="mt-3 text-xs text-ink-soft">
                  <span className="font-bold">{t('budget.settleTitle')}</span>
                  <br />
                  {b.settlement.transfers.map((x) => t('budget.settleLine', { from: x.from.startsWith('#') ? t('budget.otherTraveller', { n: x.from.slice(1) }) : x.from, to: x.to, amount: formatMoney(x.amount, b.currency, lang) })).join(lang === 'zh' ? '；' : '; ')}
                </p>
              )}
            </div>
          </section>
        )}
      </div>
    </Container>
  )
}
