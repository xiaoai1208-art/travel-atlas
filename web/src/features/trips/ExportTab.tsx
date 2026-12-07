import { CalendarPlus, Database, FileText } from 'lucide-react'
import { Button, ButtonLink } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { useMe } from '../auth/queries'
import { useI18n } from '../../i18n/I18nProvider'
import { downloadText, tripToIcs } from './ics'
import type { TripDetail } from './types'

/** The trip's 导出 tab: printable handbook, calendar file, full backup. */
export function ExportTab({ trip }: { trip: TripDetail }) {
  const { t } = useI18n()
  // Backups hold everyone's data: only the administrator manages them.
  const isAdmin = useMe().data?.user?.isAdmin ?? false
  const timed = trip.days.reduce((s, d) => s + d.activities.filter((a) => a.startTime).length, 0)
  const safeName = trip.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'trip'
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
          onClick={() => downloadText(`${safeName}.ics`, tripToIcs(trip, { assumedHour: t('export.assumedHour'), source: t('export.sourceLabel') }), 'text/calendar;charset=utf-8')}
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
