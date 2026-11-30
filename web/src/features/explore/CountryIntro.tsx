import { BookOpen, ExternalLink, Info } from 'lucide-react'
import { Card, CardTitle } from '../../components/ui/Card'
import { ErrorState, LoadingState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import { formatDate } from '../../lib/format'
import { useCountrySummary } from './queries'

/** Wikipedia introduction for a country, Chinese first, with source and licence. */
export function CountryIntro({ code }: { code: string }) {
  const { t, lang } = useI18n()
  const q = useCountrySummary(code, lang)
  return (
    <Card className="p-5">
      <CardTitle icon={<BookOpen />}>{t('country.intro')}</CardTitle>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : !q.data.summary ? (
        <p className="text-sm text-muted">{t('data.unavailable')}</p>
      ) : (
        <>
          {q.data.requestedLang === 'zh' && q.data.summary.lang === 'en' && (
            <p className="mb-2 inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-xs text-warning">
              <Info className="size-3.5" /> {t('country.noZhArticle')}
            </p>
          )}
          <p className="text-sm leading-7 whitespace-pre-line text-ink">{q.data.summary.extract}</p>
          <p className="mt-3 text-[11px] text-muted">
            {t('country.wikiSource')}{' '}
            <a href={q.data.summary.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline hover:text-ink-soft">
              {q.data.summary.title} <ExternalLink className="size-3" />
            </a>{' '}
            · {q.data.summary.licence} · {t('data.fetched', { date: formatDate(q.data.summary.fetchedAt, lang, { year: 'numeric', month: 'short', day: 'numeric' }) })}
          </p>
        </>
      )}
    </Card>
  )
}

