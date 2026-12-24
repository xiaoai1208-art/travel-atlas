import { CircleAlert, CircleCheck, CircleHelp } from 'lucide-react'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'
import { formatDate, formatNumber } from '../../lib/format'
import { cn } from '../../lib/cn'
import type { PlanCheck } from './types'

const TEXT: Record<PlanCheck['kind'], MessageKey> = {
  closed_then: 'check.kind.closed_then',
  long_transfer: 'check.kind.long_transfer',
  winter_drive: 'check.kind.winter_drive',
  season_unknown: 'check.kind.season_unknown',
  dark_outdoor: 'check.kind.dark_outdoor',
  holiday: 'check.kind.holiday',
  flight_time: 'check.kind.flight_time',
  empty_city: 'check.kind.empty_city',
  no_hours: 'check.kind.no_hours',
  after_closing: 'check.kind.after_closing',
}

/**
 * The planner's "before you go" check: problems ("fail") first, then what the data could not confirm
 * ("verify"), each with its day when it has one.
 */
export function PlanChecks({ checks, className }: { checks: PlanCheck[]; className?: string }) {
  const { t, lang } = useI18n()
  const names = (c: PlanCheck) =>
    (c.names ?? [])
      .map((n) => (lang === 'zh' ? (n.zh ?? n.en) : (n.en ?? n.zh)))
      .filter(Boolean)
      .join(lang === 'zh' ? '、' : ', ')
  if (checks.length === 0)
    return (
      <p className={cn('flex items-start gap-1.5 rounded-xl bg-sage-50 px-3 py-2 text-xs text-ink', className)}>
        <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-sage-500" aria-hidden /> {t('check.none')}
      </p>
    )
  return (
    <ul className={cn('space-y-1.5', className)}>
      {checks.map((c, i) => {
        const list = names(c)
        const text = t(TEXT[c.kind], {
          from: c.from ?? '',
          to: c.to ?? '',
          km: c.km ?? 0,
          h: formatNumber(Math.round((c.minutes ?? 0) / 6) / 10, lang, 1),
          names: list,
          holiday: c.holiday ?? '',
        })
        const extra = [
          c.kind === 'long_transfer' && c.winter ? t('planner.plan.winterNoDrive') : '',
          c.kind === 'holiday' && list ? t('check.holidayPlaces', { names: list }) : '',
          c.kind === 'no_hours' && c.total ? t('check.more', { n: c.total }) : '',
        ].filter(Boolean)
        return (
          <li
            key={i}
            className={cn(
              'handbook-avoid flex items-start gap-2 rounded-lg px-3 py-2 text-xs leading-relaxed',
              c.level === 'fail' ? 'bg-danger/10 text-danger' : 'bg-amber-50 text-ink',
            )}
          >
            {c.level === 'fail' ? (
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            ) : (
              <CircleHelp className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
            )}
            <span>
              <span className={cn('mr-1.5 font-bold', c.level === 'fail' ? '' : 'text-warning')}>{t(c.level === 'fail' ? 'check.fail' : 'check.verify')}</span>
              {c.day !== null && (
                <span className="mr-1.5 font-bold">
                  {t('check.day', { n: c.day + 1 })}
                  {c.date ? ` · ${formatDate(c.date, lang, { month: 'short', day: 'numeric' })}` : ''}
                </span>
              )}
              {text}
              {extra.length > 0 && ` ${extra.join(' ')}`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
