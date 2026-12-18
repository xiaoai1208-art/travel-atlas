import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { CalendarDays, Camera, Earth, Images, Luggage, NotebookPen, Plus, X } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { SelectField } from '../../components/ui/Field'
import { Flag } from '../../components/ui/Flag'
import { StatTile } from '../../components/ui/StatTile'
import { ErrorState, LoadingState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import { formatDate, formatMoney } from '../../lib/format'
import { useCountries } from '../explore/queries'
import { useArchive, useMemoryMutations } from './queries'
import { useLocalizedTripText } from '../trips/useLocalized'
import type { ArchiveTrip } from './types'
import { countryParam, tripCountries } from '../trips/countries'

function TripRow({ trip }: { trip: ArchiveTrip }) {
  const { t, lang } = useI18n()
  const text = useLocalizedTripText(trip.name, trip.destinationName, countryParam(trip))
  return (
    <li className="flex gap-3 py-3">
      {trip.cover ? (
        <img src={trip.cover} alt="" loading="lazy" className="size-16 shrink-0 rounded-lg object-cover" />
      ) : (
        <div className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-sage-100 text-sage-500">
          {trip.countryCode ? (
            <span className="flex flex-wrap items-center justify-center gap-1">
              {tripCountries(trip).slice(0, 4).map((code) => (
                <Flag key={code} code={code} className={tripCountries(trip).length > 1 ? '!h-3 !w-4' : '!h-5 !w-7'} />
              ))}
            </span>
          ) : (
            <Luggage className="size-5" aria-hidden />
          )}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <Link to={`/trips/${trip.id}`} className="font-bold text-ink hover:underline">
          {text.name}
        </Link>
        <div className="text-[11px] text-ink-soft">
          {text.destination} · {formatDate(trip.startDate, lang)} – {formatDate(trip.endDate, lang)} · {t('trip.days', { n: trip.days })}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-soft">
          <span>{t('archive.activities', { n: trip.activities })}</span>
          <span>{t('archive.spent', { amount: formatMoney(trip.spent, trip.currency, lang) })}</span>
          <Link to={`/memories?trip=${trip.id}`} className="underline hover:text-ink">
            {t('archive.memoriesPhotos', { m: trip.memories, p: trip.photos })}
          </Link>
          <Link to={`/trips/${trip.id}?tab=itinerary`} className="underline hover:text-ink">
            {t('archive.viewItinerary')}
          </Link>
        </div>
      </div>
    </li>
  )
}

export function ArchiveOverview() {
  const { t, lang } = useI18n()
  const q = useArchive()
  const countries = useCountries()
  const m = useMemoryMutations()
  const [adding, setAdding] = useState('')
  const name = useMemo(() => {
    const map = new Map((countries.data?.countries ?? []).map((c) => [c.code, lang === 'zh' ? c.name.zh : c.name.en]))
    return (code: string) => map.get(code) ?? code
  }, [countries.data, lang])
  if (q.isPending) return <LoadingState />
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
  const a = q.data
  const finished = a.trips.filter((x) => x.finished)
  const upcoming = a.trips.filter((x) => !x.finished)
  const visited = new Set(a.countries.map((c) => c.code))
  const choices = [...(countries.data?.countries ?? [])].filter((c) => !visited.has(c.code)).sort((x, y) => name(x.code).localeCompare(name(y.code), lang === 'zh' ? 'zh-Hans-CN' : 'en'))

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile label={t('archive.stat.countries')} value={a.stats.countries} emphasis />
        <StatTile label={t('archive.stat.finished')} value={a.stats.tripsFinished} emphasis />
        <StatTile label={t('archive.stat.days')} value={a.stats.daysTravelled} emphasis />
        <StatTile label={t('archive.stat.upcoming')} value={a.stats.tripsUpcoming} />
        <StatTile label={t('archive.stat.memories')} value={a.stats.memories} />
        <StatTile label={t('archive.stat.photos')} value={a.stats.photos} />
      </div>

      <Card className="p-5">
        <CardTitle icon={<Earth />}>{t('archive.countries')}</CardTitle>
        {a.countries.length === 0 ? (
          <p className="text-sm text-ink-soft">{t('archive.noCountries')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {a.countries.map((c) => (
              <li key={c.code} className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pr-2 pl-2.5 text-xs">
                <Flag code={c.code} />
                <Link to={`/explore/country/${c.code}`} className="font-bold text-ink hover:underline">
                  {name(c.code)}
                </Link>
                <span className="text-ink-soft">
                  {c.trips > 0 ? t('archive.countryTrips', { n: c.trips }) : t('archive.addedByHand')}
                  {c.lastVisit && ` · ${formatDate(c.lastVisit, lang, { year: 'numeric', month: 'short' })}`}
                </span>
                {c.manual && (
                  <button
                    type="button"
                    onClick={() => m.setVisited.mutate(a.manual.filter((x) => x !== c.code))}
                    className="rounded-full p-0.5 text-ink-soft hover:bg-sage-100 hover:text-ink"
                    aria-label={t('archive.removeCountry', { name: name(c.code) })}
                    title={c.trips > 0 ? t('archive.removeManualOnly') : undefined}
                  >
                    <X className="size-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <SelectField label={t('archive.addCountry')} value={adding} onChange={(e) => setAdding(e.target.value)} wrapperClassName="w-60">
            <option value="">{t('planner.dest.chooseCountry')}</option>
            {choices.map((c) => (
              <option key={c.code} value={c.code}>
                {name(c.code)}
              </option>
            ))}
          </SelectField>
          <Button
            variant="secondary"
            icon={<Plus className="size-4" />}
            disabled={!adding}
            loading={m.setVisited.isPending}
            onClick={() => m.setVisited.mutate([...a.manual, adding], { onSuccess: () => setAdding('') })}
          >
            {t('archive.add')}
          </Button>
          <p className="w-full text-[11px] text-muted">{t('archive.countriesHint')}</p>
        </div>
      </Card>

      <Card className="p-5">
        <CardTitle icon={<NotebookPen />}>{t('archive.finishedTrips')}</CardTitle>
        {finished.length === 0 ? <p className="text-sm text-ink-soft">{t('archive.noFinished')}</p> : <ul className="divide-y divide-line">{finished.map((tr) => <TripRow key={tr.id} trip={tr} />)}</ul>}
      </Card>
      {upcoming.length > 0 && (
        <Card className="p-5">
          <CardTitle icon={<CalendarDays />}>{t('archive.upcomingTrips')}</CardTitle>
          <ul className="divide-y divide-line">
            {upcoming.map((tr) => (
              <TripRow key={tr.id} trip={tr} />
            ))}
          </ul>
        </Card>
      )}
      <p className="flex items-center gap-1.5 text-[11px] text-muted">
        <Camera className="size-3.5" aria-hidden /> <Images className="size-3.5" aria-hidden /> {t('archive.finishedHint')}
      </p>
    </div>
  )
}
