import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, CalendarDays, ListChecks, MapPin, Trash2, Users } from 'lucide-react'
import { roleLabel } from './SharePanel'
import { buttonClasses, IconButton } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { Flag } from '../../components/ui/Flag'
import { SmartImage } from '../../components/ui/SmartImage'
import { useI18n } from '../../i18n/I18nProvider'
import { formatDateRange, formatMoney } from '../../lib/format'
import type { LandmarkProfile } from '../explore/types'
import { useDeleteTrip } from './queries'
import { tripCountdown, tripPhase, phaseLabel } from './phase'
import { useLocalizedTripText } from './useLocalized'
import type { TripSummary } from './types'
import { countryParam, tripCountries } from './countries'

export function TripCard({ trip, landmark }: { trip: TripSummary; landmark: LandmarkProfile | undefined }) {
  const { t, lang } = useI18n()
  const del = useDeleteTrip()
  const [confirm, setConfirm] = useState(false)
  const phase = tripPhase(trip)
  const cd = tripCountdown(trip)
  const text = useLocalizedTripText(trip.name, trip.destinationName, countryParam(trip))

  return (
    <article className="relative overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <SmartImage
        variant="card"
        image={landmark?.image ?? null}
        alt={text.destination}
        fallback={trip.countryCode ? <Flag code={trip.countryCode} className="!h-10 !w-14" /> : <MapPin className="size-6" />}
      />
      {(trip.role ?? 'owner') === 'owner' && (
        <IconButton label={t('action.delete')} tone="danger" className="absolute top-2 right-2" onClick={() => setConfirm(true)}>
          <Trash2 className="size-4" />
        </IconButton>
      )}
      <div className="p-4">
        <div className="flex items-center justify-between gap-2">
          <span className={phase === 'ongoing' ? 'rounded-full bg-sage-500 px-2.5 py-0.5 text-[11px] font-bold text-white' : 'rounded-full bg-sage-100 px-2.5 py-0.5 text-[11px] font-bold text-forest-700'}>
            {t(phaseLabel[phase])} · {t(cd.key, { n: cd.n, total: cd.total ?? 0 })}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sage-100 px-2.5 py-0.5 text-[11px] font-bold text-forest-700">
            <CalendarDays className="size-3" aria-hidden />
            {t('trip.days', { n: trip.dayCount })}
          </span>
        </div>
        <h3 className="mt-2 text-lg font-medium text-ink">
          <Link to={`/trips/${trip.id}`} className="hover:underline">
            {text.name}
          </Link>
        </h3>
        <p className="mt-1 flex items-center gap-1 text-xs text-ink-soft">
          <MapPin className="size-3.5" aria-hidden /> <span className="min-w-0 truncate">{text.destination}</span>
          {tripCountries(trip).length > 1 && (
            <span className="ml-1 inline-flex shrink-0 gap-1">
              {tripCountries(trip).map((code) => (
                <Flag key={code} code={code} className="!h-3 !w-4" />
              ))}
            </span>
          )}
        </p>
        <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-soft">
          <CalendarDays className="size-3.5" aria-hidden /> {formatDateRange(trip.startDate, trip.endDate, lang)}
        </p>
        <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-soft">
          <ListChecks className="size-3.5" aria-hidden /> {t('trip.activities', { n: trip.activityCount })}
        </p>
        {trip.memberCount > 1 && (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-soft">
            <Users className="size-3.5" aria-hidden /> {t('share.cardShared', { n: trip.memberCount })}
            {trip.role && trip.role !== 'owner' && <> · {t(roleLabel[trip.role])}</>}
          </p>
        )}

        <div className="mt-4 flex items-center justify-between">
          <span className="text-[15px] font-bold text-forest-700">{trip.budget !== null ? formatMoney(trip.budget, trip.currency, lang) : t('trip.noBudget')}</span>
          <Link to={`/trips/${trip.id}`} className={buttonClasses('primary', 'sm')}>
            {t('trip.open')} <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>
      <ConfirmDialog
        open={confirm}
        title={t('trip.deleteTitle')}
        message={t('trip.deleteMessage', { name: text.name })}
        confirmLabel={t('action.delete')}
        busy={del.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate(trip.id, { onSuccess: () => setConfirm(false) })}
      />
    </article>
  )
}
