import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BadgeCheck, Image as ImageIcon, LoaderCircle, RotateCw, Search } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { Flag } from '../../components/ui/Flag'
import { SmartImage } from '../../components/ui/SmartImage'
import { StatTile } from '../../components/ui/StatTile'
import { ErrorState, LoadingState } from '../../components/ui/States'
import { Tabs } from '../../components/ui/Tabs'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'
import { api } from '../../lib/api'
import { cn } from '../../lib/cn'
import type { LandmarkRef } from '../explore/types'
import { landmarkName } from '../explore/landmarkName'

type ExportRow = {
  code: string
  nameEn: string
  nameZh: string
  status: 'curated' | 'auto' | 'none' | 'pending'
  method: string | null
  primaryLandmark: LandmarkRef | null
  secondaryLandmarks: LandmarkRef[]
  heroImage: {
    file: string
    url: string
    sourcePage: string
    author: string | null
    licence: string | null
    licenceUrl: string | null
    width: number | null
    height: number | null
    srcset: Array<{ width: number; url: string }>
    fullUrl: string
  } | null
  note: string
}

type Status = {
  countries: { total: number; built: number; curated: number; auto: number; none: number }
  job: { running: boolean; current: string | null; queued: number; recentErrors: Array<{ key: string; error: string }> }
}

type Filter = 'all' | ExportRow['status']

const statusLabel: Record<ExportRow['status'], MessageKey> = {
  curated: 'landmark.status.curated',
  auto: 'landmark.status.auto',
  none: 'landmark.status.none',
  pending: 'landmark.status.pending',
}

const statusStyle: Record<ExportRow['status'], string> = {
  curated: 'bg-sage-100 text-forest-700',
  auto: 'bg-sky-50 text-sky-800',
  none: 'bg-amber-50 text-warning',
  pending: 'bg-page text-muted',
}

/** Review screen for the country → landmark mapping: progress, every country's pick, and per-country re-matching. */
export function LandmarkReview() {
  const { t, lang } = useI18n()
  const qc = useQueryClient()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  const status = useQuery({
    queryKey: ['landmarks', 'status'],
    queryFn: () => api<Status>('/landmarks/status'),
    refetchInterval: (q) => (q.state.data?.job.running ? 5000 : false),
  })
  const rows = useQuery({
    queryKey: ['landmarks', 'export'],
    queryFn: () => api<ExportRow[]>('/landmarks/export'),
    refetchInterval: status.data?.job.running ? 15000 : false,
  })
  const rebuild = useMutation({
    mutationFn: (body: { scope: 'missing' } | { scope: 'country'; code: string }) => api<{ queued: number }>('/landmarks/rebuild', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['landmarks'] }),
  })

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (rows.data ?? []).filter(
      (r) =>
        (filter === 'all' || r.status === filter) &&
        (!q || [r.code, r.nameEn, r.nameZh, r.primaryLandmark?.nameEn ?? '', r.primaryLandmark?.nameZh ?? ''].join(' ').toLowerCase().includes(q)),
    )
  }, [rows.data, filter, query])

  const c = status.data?.countries
  const job = status.data?.job
  const pending = c ? c.total - c.built : 0

  return (
    <Card className="p-5">
      <CardTitle
        icon={<ImageIcon />}
        actions={
          <Button size="sm" variant="secondary" icon={<RotateCw className="size-3.5" />} loading={rebuild.isPending} onClick={() => rebuild.mutate({ scope: 'missing' })}>
            {t('landmark.rebuildMissing')}
          </Button>
        }
      >
        {t('landmark.reviewTitle')}
      </CardTitle>
      <p className="mb-4 text-xs leading-relaxed text-ink-soft">{t('landmark.reviewIntro')}</p>

      {status.isError ? (
        <ErrorState message={status.error.message} onRetry={() => status.refetch()} />
      ) : c && job ? (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <StatTile label={t('landmark.status.curated')} value={c.curated} />
            <StatTile label={t('landmark.status.auto')} value={c.auto} />
            <StatTile label={t('landmark.status.none')} value={c.none} />
            <StatTile label={t('landmark.status.pending')} value={pending} />
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
            {job.running ? (
              <>
                <LoaderCircle className="size-3 animate-spin" aria-hidden />
                {t('landmark.jobRunning', { current: job.current ?? '', queued: job.queued })}
              </>
            ) : (
              t('landmark.jobIdle')
            )}
          </p>
        </>
      ) : (
        <LoadingState />
      )}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          items={(['all', 'curated', 'auto', 'none', 'pending'] as Filter[]).map((k) => ({ key: k, label: k === 'all' ? t('explore.all') : t(statusLabel[k]) }))}
          value={filter}
          onChange={setFilter}
          ariaLabel={t('landmark.filter')}
        />
        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('landmark.search')} aria-label={t('landmark.search')} className="field-control !rounded-full pl-9" />
        </div>
      </div>

      {rows.isPending ? (
        <LoadingState />
      ) : rows.isError ? (
        <ErrorState message={rows.error.message} onRetry={() => rows.refetch()} />
      ) : (
        <ul className="divide-y divide-line">
          {list.map((r) => (
            <li key={r.code} className="flex items-center gap-3 py-2.5">
              <div className="w-24 shrink-0 overflow-hidden rounded-lg">
                <SmartImage
                  variant="card"
                  zoomable
                  aspect={5 / 3}
                  sizes="96px"
                  image={
                    r.heroImage
                      ? { ...r.heroImage, largeUrl: r.heroImage.url, sourceUrl: r.heroImage.sourcePage, title: (r.primaryLandmark ? landmarkName(r.primaryLandmark, lang) : null) ?? undefined }
                      : null
                  }
                  alt={(r.primaryLandmark ? landmarkName(r.primaryLandmark, lang) : null) ?? (lang === 'zh' ? r.nameZh : r.nameEn)}
                  fallback={<Flag code={r.code} className="!h-5 !w-7" />}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-sm font-medium text-ink">
                  <Flag code={r.code} className="!h-3 !w-4" />
                  {lang === 'zh' ? r.nameZh : r.nameEn}
                  <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', statusStyle[r.status])}>
                    {r.status === 'curated' && <BadgeCheck className="mr-0.5 inline size-3" aria-hidden />}
                    {t(statusLabel[r.status])}
                  </span>
                </div>
                <div className="truncate text-xs text-ink-soft">
                  {r.primaryLandmark ? landmarkName(r.primaryLandmark, lang) : r.status === 'pending' ? t('landmark.status.pending') : t('landmark.none')}
                  {r.heroImage && (
                    <>
                      {' · '}
                      <a href={r.heroImage.sourcePage} target="_blank" rel="noreferrer" className="hover:underline">
                        {r.heroImage.author ?? t('media.unknownAuthor')} · {r.heroImage.licence}
                      </a>
                    </>
                  )}
                </div>
              </div>
              <IconButton
                label={t('landmark.rematch')}
                disabled={rebuild.isPending}
                onClick={() => rebuild.mutate({ scope: 'country', code: r.code })}
              >
                <RotateCw className="size-3.5" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
