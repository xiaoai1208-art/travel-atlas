import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeft, BookOpen, ExternalLink, Info, Landmark, MapPin, Mountain, Navigation, Sparkles, Users } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Button } from '../components/ui/Button'
import { Card, CardTitle } from '../components/ui/Card'
import { CreditLine } from '../components/ui/CommonsImage'
import { Flag } from '../components/ui/Flag'
import { Eyebrow } from '../components/ui/PageHeader'
import { SmartImage } from '../components/ui/SmartImage'
import { StatTile } from '../components/ui/StatTile'
import { ErrorState, LoadingState } from '../components/ui/States'
import { useCountries } from '../features/explore/queries'
import { WeatherCard } from '../features/explore/WeatherCard'
import { placeTypeLabel } from '../features/places/labels'
import { AttractionCard } from '../features/places/PlaceCards'
import { NearbyPanel } from '../features/places/NearbyPanel'
import { placeTarget, usePlaceDetail, usePlacePlaces } from '../features/places/queries'
import type { GeoPlace, PlaceDetail } from '../features/places/types'
import { useI18n } from '../i18n/I18nProvider'
import { ApiError } from '../lib/api'
import { formatCompact, formatDate, formatNumber } from '../lib/format'
import { NotFoundPage } from './NotFoundPage'


function Facts({ detail }: { detail: PlaceDetail }) {
  const { t, lang } = useI18n()
  const { place, facts } = detail
  const na = t('data.unavailable')
  return (
    <Card className="p-5">
      <CardTitle icon={<Info />}>{t('country.facts')}</CardTitle>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <StatTile
          label={t('place.population')}
          value={<span className="inline-flex items-center gap-1"><Users className="size-3.5" />{facts?.population != null ? formatCompact(facts.population, lang) : na}</span>}
          hint={facts?.populationDate ? t('place.asOf', { date: facts.populationDate.slice(0, 4) }) : undefined}
        />
        <StatTile
          label={t('place.elevation')}
          value={<span className="inline-flex items-center gap-1"><Mountain className="size-3.5" />{facts?.elevationM != null ? `${formatNumber(facts.elevationM, lang)} m` : na}</span>}
        />
        <StatTile
          label={t('place.coordinates')}
          value={<span className="inline-flex items-center gap-1"><Navigation className="size-3.5" />{`${place.latlng[0].toFixed(3)}, ${place.latlng[1].toFixed(3)}`}</span>}
        />
        <StatTile
          label={t('place.website')}
          value={
            facts?.website ? (
              <a href={facts.website} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 truncate underline hover:text-forest-700">
                {new URL(facts.website).hostname.replace(/^www\./, '')} <ExternalLink className="size-3 shrink-0" />
              </a>
            ) : (
              na
            )
          }
        />
      </div>
      <p className="mt-3 text-[11px] text-muted">
        {t('place.factsSource')}{' '}
        <a href={place.osmUrl} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">{place.osmType === 'wikidata' ? 'Wikidata' : 'OpenStreetMap'}</a> ({place.osmType === 'wikidata' ? 'CC0' : 'ODbL'})
        {place.wikidataId && (
          <>
            {' · '}
            <a href={`https://www.wikidata.org/wiki/${place.wikidataId}`} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">Wikidata {place.wikidataId}</a> (CC0)
          </>
        )}
        {detail.factsError && <span className="text-warning"> · {t('place.factsError')}</span>}
      </p>
    </Card>
  )
}

function Intro({ detail }: { detail: PlaceDetail }) {
  const { t, lang } = useI18n()
  const s = detail.summary
  return (
    <Card className="p-5">
      <CardTitle icon={<BookOpen />}>{t('country.intro')}</CardTitle>
      {!s ? (
        <p className="text-sm text-muted">{t('data.unavailable')}</p>
      ) : (
        <>
          {lang === 'zh' && s.lang === 'en' && (
            <p className="mb-2 inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-xs text-warning">
              <Info className="size-3.5" /> {t('country.noZhArticle')}
            </p>
          )}
          <p className="text-sm leading-7 whitespace-pre-line text-ink">{s.extract}</p>
          <p className="mt-3 text-[11px] text-muted">
            {t('country.wikiSource')}{' '}
            <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline hover:text-ink-soft">
              {s.title} <ExternalLink className="size-3" />
            </a>{' '}
            · {s.licence} · {t('data.fetched', { date: formatDate(s.fetchedAt, lang, { year: 'numeric', month: 'short', day: 'numeric' }) })}
          </p>
        </>
      )}
    </Card>
  )
}

function Attractions({ place }: { place: GeoPlace }) {
  const { t } = useI18n()
  const q = usePlacePlaces(place.osmType, String(place.osmId), true)
  return (
    <>
      <Card className="p-5">
        <CardTitle icon={<Landmark />}>{t('place.attractions')}</CardTitle>
        {q.isPending ? (
          <LoadingState slow label={t('place.attractionsLoading')} />
        ) : q.isError ? (
          <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
        ) : q.data.attractions.length === 0 ? (
          <p className="text-sm text-muted">{t('place.noAttractions')}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {q.data.attractions.map((p) => (
              <AttractionCard key={p.id} p={p} />
            ))}
          </ul>
        )}
        <p className="mt-3 text-[11px] text-muted">{t('place.attractionsSource')}</p>
      </Card>

      <NearbyPanel target={placeTarget(place)} wikidataFood={q.data?.food} />
    </>
  )
}

export function PlacePage() {
  const { osmType = '', osmId = '' } = useParams()
  const { t, lang } = useI18n()
  const navigate = useNavigate()
  const q = usePlaceDetail(osmType, osmId, lang)
  const countries = useCountries()

  if (q.isError && q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 400)) return <NotFoundPage />

  return (
    <Container className="pt-8">
      <Link to="/explore" className="mb-4 inline-flex items-center gap-1 text-[13px] font-bold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> {t('nav.explore')}
      </Link>

      {q.isPending ? (
        <LoadingState slow />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : (
        (() => {
          const { place, facts } = q.data
          const heroImage = facts?.image ?? q.data.photo ?? null
          const country = place.countryCode ? countries.data?.countries.find((c) => c.code === place.countryCode) : undefined
          const countryName = country ? (lang === 'zh' ? country.name.zh : country.name.en) : null
          const planWithAi = () =>
            navigate('/planner', { state: { prefill: t('place.aiPrefill', { name: place.name }) } })
          return (
            <div className="space-y-5">
              <Card className="overflow-hidden">
                {heroImage ? (
                  <SmartImage
                    variant="hero"
                    zoomable
                    image={{ ...heroImage, title: place.name }}
                    alt={place.name}
                    fallback={place.countryCode ? <Flag code={place.countryCode} className="!h-16 !w-24" /> : <MapPin className="size-8" />}
                    overlay={
                      <div className="bg-gradient-to-t from-black/60 to-transparent px-4 pt-10 pb-2">
                        <CreditLine credit={heroImage} tone="light" />
                      </div>
                    }
                  />
                ) : (
                  <div className="logo-tile flex h-44 flex-col items-center justify-center gap-2 sm:h-56">
                    {place.countryCode ? <Flag code={place.countryCode} className="!h-16 !w-24 shadow-pop" /> : <MapPin className="size-10 text-white/85" />}
                    <span className="text-xs text-white/85">{t('place.noPhoto')}</span>
                  </div>
                )}
                <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between">
                  <div className="min-w-0">
                    <Eyebrow icon={<MapPin />}>{placeTypeLabel(place.placeType, t)}</Eyebrow>
                    <h1 className="mt-3 text-3xl font-normal text-ink">{place.name}</h1>
                    <p className="mt-1 line-clamp-2 text-sm text-ink-soft">{place.displayName}</p>
                    {place.countryCode && (
                      <Link to={`/explore/country/${place.countryCode}`} className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-forest-700 hover:underline">
                        <Flag code={place.countryCode} className="!h-3.5 !w-5" />
                        {countryName ?? place.countryCode}
                      </Link>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button icon={<Sparkles className="size-4" />} onClick={planWithAi}>
                      {t('place.planWithAi')}
                    </Button>
                    <a href={place.osmUrl} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-5 text-sm font-bold text-ink hover:border-sage-200 hover:bg-sage-50">
                      {place.osmType === 'wikidata' ? 'Wikidata' : 'OpenStreetMap'} <ExternalLink className="size-3.5" />
                    </a>
                  </div>
                </div>
              </Card>

              <Facts detail={q.data} />

              <div className="grid gap-5 lg:grid-cols-5">
                <div className="lg:col-span-3">
                  <Intro detail={q.data} />
                </div>
                <div className="lg:col-span-2">
                  <WeatherCard latlng={place.latlng} placeName={place.name} />
                </div>
              </div>

              <Attractions place={place} />
            </div>
          )
        })()
      )}
    </Container>
  )
}
