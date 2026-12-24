import { useQueries } from '@tanstack/react-query'
import { CalendarPlus, Database, FileText } from 'lucide-react'
import { api } from '../../lib/api'
import { tripCities } from './tripCities'
import { Button, ButtonLink } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { useMe } from '../auth/queries'
import { useI18n } from '../../i18n/I18nProvider'
import { downloadText, tripToIcs } from './ics'
import { useLocalizedTrip } from './useLocalized'
import { readableHours } from '../places/poiLabels'
import type { TripDetail } from './types'

/** The trip's 导出 tab: printable handbook, calendar file, full backup. */
export function ExportTab({ trip }: { trip: TripDetail }) {
  const { t, lang } = useI18n()
  // The calendar in the reader's language, like the handbook (titles, notes, opening hours made readable).
  const shown = useLocalizedTrip(trip) ?? trip
  // Backups hold everyone's data: only the administrator manages them.
  const isAdmin = useMe().data?.user?.isAdmin ?? false
  const timed = trip.days.reduce((s, d) => s + d.activities.filter((a) => a.startTime).length, 0)
  const safeName = trip.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'trip'
  // Each city's time zone (Hanoi, Da Nang… or Tokyo then Seoul), for the calendar's times.
  const cities = tripCities(trip)
  const zones = useQueries({
    queries: cities.map((c) => ({
      queryKey: ['timezone', c.latlng[0], c.latlng[1]],
      queryFn: () => api<{ timeZone: string | null }>(`/timezone?lat=${c.latlng[0]}&lng=${c.latlng[1]}`).then((r) => r.timeZone),
      staleTime: 7 * 86_400_000,
    })),
  })
  const zoneOfDay = (dayIndex: number) => {
    const i = cities.findIndex((c) => c.days.includes(dayIndex + 1))
    return (i >= 0 ? zones[i]?.data : null) ?? zones[0]?.data ?? null
  }
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <Card className="p-5">
        <CardTitle icon={<FileText />}>{t('export.handbookTitle')}</CardTitle>
        <p className="mb-4 text-sm text-ink-soft">{t('export.handbookBody')}</p>
        <ButtonLink to={`/trips/${trip.id}/handbook`} icon={<FileText className="size-4" />}>
          {t('export.handbookOpen')}
        </ButtonLink>
      </Card>
      <Card className="p-5">
        <CardTitle icon={<CalendarPlus />}>{t('export.icsTitle')}</CardTitle>
        <p className="mb-4 text-sm text-ink-soft">{t('export.icsBody', { n: timed })}</p>
        <Button
          icon={<CalendarPlus className="size-4" />}
          // Waits for the time zones, so the times are written as exact moments (UTC) and not as floating times.
          disabled={zones.some((z) => z.isPending)}
          onClick={() =>
            downloadText(
              `${safeName}.ics`,
              tripToIcs(shown, { assumedHour: t('export.assumedHour'), source: t('export.sourceLabel'), hours: (raw) => readableHours(raw, lang) }, zoneOfDay),
              'text/calendar;charset=utf-8',
            )
          }
        >
          {t('export.icsDownload')}
        </Button>
      </Card>
      {isAdmin && (
      <Card className="p-5 md:col-span-2">
        <CardTitle icon={<Database />}>{t('export.backupTitle')}</CardTitle>
        <p className="mb-4 text-sm text-ink-soft">{t('export.backupBody')}</p>
        <ButtonLink to="/data" variant="secondary" icon={<Database className="size-4" />}>
          {t('export.backupOpen')}
        </ButtonLink>
      </Card>
      )}
    </div>
  )
}
