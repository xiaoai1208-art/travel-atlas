import { useDeferredValue, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ChevronRight, Earth, MapPin, Search } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { Flag } from '../components/ui/Flag'
import { Tabs } from '../components/ui/Tabs'
import { CountryCard } from '../features/explore/CountryCard'
import { continentLabel, continents } from '../features/explore/labels'
import { useCountries, useCountryMedia } from '../features/explore/queries'
import type { Continent, Country } from '../features/explore/types'
import { placeTypeLabel } from '../features/places/labels'
import { foldText } from '../features/places/normalize'
import { placeUrl, usePlaceSearch } from '../features/places/queries'
import { useI18n } from '../i18n/I18nProvider'

const PAGE = 24
type Filter = 'all' | Continent

/** q is already folded: case and accents ignored, so "reykjavik" finds "Reykjavík" and the reverse. */
function matches(c: Country, q: string, capitalZh: string | null | undefined) {
  if (!q) return true
  const hay = foldText([c.name.en, c.name.zh, c.name.officialEn, c.name.officialZh, c.code, c.cca3, ...c.capital, capitalZh ?? ''].join(' '))
  return hay.includes(q)
}

/** Any city, town, region or island in the world (OpenStreetMap), searched on Enter / button — never while typing. */
function PlaceResults({ q }: { q: string }) {
  const { t, lang } = useI18n()
  const search = usePlaceSearch(q, lang)
  return (
    <Card className="mb-6 p-5">
      <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-ink">
        <MapPin className="size-4 text-forest-700" aria-hidden /> {t('explore.placesTitle', { q })}
      </h2>
      {search.isPending ? (
        <LoadingState label={t('explore.placesLoading')} />
      ) : search.isError ? (
        <ErrorState message={search.error.message} onRetry={() => search.refetch()} />
      ) : search.data.length === 0 ? (
        <p className="text-sm text-muted">{t('explore.placesNone')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {search.data.map((p) => (
            <li key={`${p.osmType}${p.osmId}`}>
              <Link to={placeUrl(p)} className="group flex items-center gap-3 py-2.5 hover:bg-sage-50">
                {p.countryCode ? <Flag code={p.countryCode} className="!h-4 !w-6 shrink-0" /> : <MapPin className="size-4 shrink-0 text-muted" />}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-ink">
                    {p.name} <span className="ml-1 rounded-full bg-sage-100 px-2 py-0.5 text-[10px] font-bold text-forest-700">{placeTypeLabel(p.placeType, t)}</span>
                  </div>
                  <div className="truncate text-[11px] text-muted">{p.displayName}</div>
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted group-hover:text-ink" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-muted">{t('explore.placesSource')}</p>
    </Card>
  )
}

export function ExplorePage() {
  const { t, lang } = useI18n()
  const countriesQ = useCountries()
  const mediaQ = useCountryMedia()
  const [query, setQuery] = useState('')
  const [continent, setContinent] = useState<Filter>('all')
  const [limit, setLimit] = useState(PAGE)
  const [placeQ, setPlaceQ] = useState('')
  const q = useDeferredValue(foldText(query))
  const canSearchPlaces = query.trim().length >= 2
  const searchPlaces = () => {
    if (canSearchPlaces) setPlaceQ(query.trim())
  }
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
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault()
            searchPlaces()
          }}
        >
        <div className="relative flex-1">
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
          <Button type="submit" variant="secondary" icon={<MapPin className="size-4" />} disabled={!canSearchPlaces}>
            {t('explore.searchPlaces')}
          </Button>
        </form>
        <p className="mt-1.5 text-[11px] text-muted">{t('explore.searchHint')}</p>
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

      {placeQ && <PlaceResults q={placeQ} />}

      {countriesQ.isPending ? (
        <LoadingState />
      ) : countriesQ.isError ? (
        <ErrorState message={countriesQ.error.message} onRetry={() => countriesQ.refetch()} />
      ) : filtered.length === 0 ? (
        placeQ && foldText(placeQ) === q ? null : (
          <Card>
            <EmptyState
              icon={<Search />}
              title={t('explore.noResults')}
              description={t('explore.noResultsHint')}
              action={
                canSearchPlaces ? (
                  <Button icon={<MapPin className="size-4" />} onClick={searchPlaces}>
                    {t('explore.searchPlacesFor', { q: query.trim() })}
                  </Button>
                ) : undefined
              }
            />
          </Card>
        )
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
