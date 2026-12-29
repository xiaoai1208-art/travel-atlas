import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { api } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useI18n } from '../../i18n/I18nProvider'

type Advisory = { country: string; level: 3 | 4; title: string; url: string; updated: string | null }

/**
 * The U.S. Department of State's travel advisory when it is level 3 ("reconsider") or 4 ("do not
 * travel") for one of these countries — read live, shown above everything else. Nothing when the source
 * is down (never a guess).
 */
export function AdvisoryBanner({ countries, className }: { countries: string[]; className?: string }) {
  const { t } = useI18n()
  const key = [...new Set(countries.filter((c) => /^[A-Z]{2}$/.test(c)))].sort().join(',')
  const q = useQuery({
    queryKey: ['advisories', key],
    queryFn: () => api<{ advisories: Advisory[] }>(`/geo/advisories?countries=${key}`),
    enabled: !!key,
    staleTime: 6 * 3600_000,
  })
  const list = q.data?.advisories ?? []
  if (!list.length) return null
  return (
    <div className={cn('space-y-2', className)}>
      {list.map((a) => (
        <div key={a.country} role="alert" className={cn('flex items-start gap-2 rounded-xl border px-4 py-3 text-sm', a.level === 4 ? 'border-danger/50 bg-danger/5 text-danger' : 'border-warning/40 bg-amber-50 text-warning')}>
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <div className="font-bold">{t(a.level === 4 ? 'advisory.level4' : 'advisory.level3', { country: a.title.split(' - ')[0] ?? a.country })}</div>
            <p className="mt-0.5 text-xs text-ink-soft">
              {t('advisory.body')}{' '}
              <a href={a.url} target="_blank" rel="noreferrer" className="font-bold underline">
                travel.state.gov
              </a>
            </p>
          </div>
        </div>
      ))}
    </div>
  )
}
