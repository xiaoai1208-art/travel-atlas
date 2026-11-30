import { useDeferredValue, useMemo, useState } from 'react'
import { Earth, Search } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { Tabs } from '../components/ui/Tabs'
import { CountryCard } from '../features/explore/CountryCard'
import { continentLabel, continents } from '../features/explore/labels'
import { useCountries, useCountryMedia } from '../features/explore/queries'
import type { Continent, Country } from '../features/explore/types'
import { useI18n } from '../i18n/I18nProvider'

const PAGE = 24
type Filter = 'all' | Continent

function matches(c: Country, q: string, capitalZh: string | null | undefined) {
  if (!q) return true
  const hay = [c.name.en, c.name.zh, c.name.officialEn, c.name.officialZh, c.code, c.cca3, ...c.capital, capitalZh ?? ''].join(' ').toLowerCase()
  return hay.includes(q)
}

export function ExplorePage() {
  const { t, lang } = useI18n()
  const countriesQ = useCountries()
  const mediaQ = useCountryMedia()
  const [query, setQuery] = useState('')
  const [continent, setContinent] = useState<Filter>('all')
  const [limit, setLimit] = useState(PAGE)
  const q = useDeferredValue(query.trim().toLowerCase())
  const media = mediaQ.data?.media

  const filtered = useMemo(() => {
    const list = countriesQ.data?.countries ?? []
    return list
      .filter((c) => (continent === 'all' || c.continent === continent) && matches(c, q, media?.[c.code]?.capital?.nameZh))
      .sort((a, b) => (lang === 'zh' ? a.name.zh.localeCompare(b.name.zh, 'zh-Hans-CN') : a.name.en.localeCompare(b.name.en)))
  }, [countriesQ.data, continent, q, media, lang])

  const tabs = [{ key: 'all' as Filter, label: t('explore.all') }, ...continents.map((c) => ({ key: c as Filter, label: t(continentLabel[c]) }))]

  return (
    <Container>
      <PageHeader eyebrow={t('nav.explore')} eyebrowIcon={<Earth />} title={t('nav.explore')} description={t('explore.description')} />

      <Card className="mb-6 p-5">
        <label htmlFor="explore-search" className="mb-1.5 block text-xs font-bold text-ink">
          {t('explore.searchLabel')}
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            id="explore-search"
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(PAGE)
            }}
            placeholder={t('explore.searchPlaceholder')}
            className="field-control !rounded-full pl-9"
          />
        </div>
        <div className="mt-4">
          <Tabs
            items={tabs}
            value={continent}
            onChange={(k) => {
              setContinent(k)
              setLimit(PAGE)
            }}
            ariaLabel={t('explore.continentFilter')}
          />
        </div>
        {countriesQ.data && (
          <p className="text-xs text-muted">
            {t('explore.count', { n: filtered.length })} · {t('explore.dataSource')}{' '}
            <a href={countriesQ.data.source.url} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">
              {countriesQ.data.source.name}
            </a>{' '}
            ({countriesQ.data.source.licence}) · {t('explore.photoSource')}
          </p>
        )}
      </Card>

      {countriesQ.isPending ? (
        <LoadingState />
      ) : countriesQ.isError ? (
        <ErrorState message={countriesQ.error.message} onRetry={() => countriesQ.refetch()} />
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState icon={<Search />} title={t('explore.noResults')} description={t('explore.noResultsHint')} />
        </Card>
      ) : (
        <>
          {mediaQ.isError && <p className="mb-3 text-xs text-warning">{t('explore.mediaError')}</p>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.slice(0, limit).map((c) => (
              <CountryCard key={c.code} country={c} media={media?.[c.code]} landmark={mediaQ.data?.landmarks[c.code]} />
            ))}
          </div>
          {limit < filtered.length && (
            <div className="mt-8 flex justify-center">
              <Button variant="secondary" onClick={() => setLimit((n) => n + PAGE)}>
                {t('explore.showMore', { n: filtered.length - limit })}
              </Button>
            </div>
          )}
        </>
      )}
    </Container>
  )
}
