import { Link, useParams } from 'react-router'
import { ArrowLeft, BadgeCheck, BookOpen, ChevronRight, Coins, Earth, Info, Landmark, Languages, LoaderCircle, MapPin, Mountain, Ruler, Users } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { ButtonLink } from '../components/ui/Button'
import { Card, CardTitle } from '../components/ui/Card'
import { CreditLine } from '../components/ui/CommonsImage'
import { SmartImage } from '../components/ui/SmartImage'
import { Flag } from '../components/ui/Flag'
import { Eyebrow } from '../components/ui/PageHeader'
import { StatTile } from '../components/ui/StatTile'
import { ErrorState, LoadingState } from '../components/ui/States'
import { continentLabel } from '../features/explore/labels'
import { useCountry, usePopularCities } from '../features/explore/queries'
import type { Country, CountryMedia, LandmarkProfile } from '../features/explore/types'
import { landmarkName } from '../features/explore/landmarkName'
import { WeatherCard } from '../features/explore/WeatherCard'
import { CountryIntro } from '../features/explore/CountryIntro'
import { CountryPlaces } from '../features/explore/CountryPlaces'
import { useI18n } from '../i18n/I18nProvider'
import { currencyName, formatCompact, formatNumber, languageName } from '../lib/format'
import { NotFoundPage } from './NotFoundPage'
import { ApiError } from '../lib/api'

function Facts({ country, media }: { country: Country; media: CountryMedia | null }) {
  const { t, lang } = useI18n()
  const capital = lang === 'zh' ? (media?.capital?.nameZh ?? country.capital[0]) : country.capital[0]
  const sep = lang === 'zh' ? '、' : ', '
  const currencies = country.currencies.map((c) => `${currencyName(c.code, c.name, lang)}${c.symbol ? ` (${c.symbol})` : ''}`).join(sep)
  const languages = country.languages.map((l) => languageName(l.code, l.name, lang)).join(sep)
  const na = t('data.unavailable')
  return (
    <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
      <StatTile label={t('country.capital')} value={<span className="inline-flex items-center gap-1"><Landmark className="size-3.5" />{capital ?? na}</span>} />
      <StatTile label={t('country.currency')} value={<span className="inline-flex items-center gap-1"><Coins className="size-3.5" />{currencies || na}</span>} />
      <StatTile label={t('country.languages')} value={<span className="inline-flex items-center gap-1"><Languages className="size-3.5" />{languages || na}</span>} />
      <StatTile label={t('country.continent')} value={<span className="inline-flex items-center gap-1"><Earth className="size-3.5" />{t(continentLabel[country.continent])}</span>} hint={country.subregion || undefined} />
      <StatTile label={t('country.area')} value={<span className="inline-flex items-center gap-1"><Ruler className="size-3.5" />{formatNumber(country.areaKm2, lang)} km²</span>} />
      <StatTile label={t('country.codes')} value={`${country.code} / ${country.cca3}`} hint={country.landlocked ? t('country.landlocked') : undefined} />
    </div>
  )
}

function Cities({ code }: { code: string }) {
  const { t, lang } = useI18n()
  const q = usePopularCities(code)
  return (
    <Card className="p-5">
      <CardTitle icon={<MapPin />}>{t('country.popularCities')}</CardTitle>
      {q.isPending ? (
        <LoadingState label={t('country.citiesLoading')} />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : q.data.cities.length === 0 ? (
        <p className="text-sm text-muted">{t('country.noCities')}</p>
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {q.data.cities.map((city) => {
              const primary = (lang === 'zh' ? city.name.zh : city.name.en) ?? city.name.en ?? city.name.zh ?? city.wikidataId
              const secondary = lang === 'zh' && city.name.en && city.name.en !== primary ? city.name.en : null
              // Prefer the city's iconic landmark; otherwise the city's own Wikidata photo — both show the actual place.
              const img = city.landmark?.image ?? city.image
              const landmarkLabel = city.landmark?.primary ? landmarkName(city.landmark.primary, lang) : null
              return (
                <li key={city.wikidataId}>
                <Link
                  to={`/explore/place/wikidata/${city.wikidataId}`}
                  className="group block h-full overflow-hidden rounded-xl border border-line bg-surface transition-shadow hover:border-sage-200 hover:shadow-card"
                  title={img ? `${landmarkLabel ? `${landmarkLabel} · ` : ''}${t('media.photo')}: ${img.author ?? t('media.unknownAuthor')} · ${img.licence ?? t('media.unknownLicence')}` : undefined}
                >
                  <SmartImage
                    variant="card"
                    aspect={16 / 10}
                    sizes="(min-width: 1024px) 270px, (min-width: 640px) 45vw, 100vw"
                    image={img ? { ...img, title: landmarkLabel ? `${landmarkLabel} · ${primary}` : primary } : null}
                    alt={landmarkLabel ? `${landmarkLabel} — ${primary}` : primary}
                    fallback={<Mountain className="size-6" />}
                  />
                  <div className="px-3 py-2.5">
                    <div className="flex items-center justify-between gap-1 text-sm font-medium text-ink">
                      {primary}
                      <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                    </div>
                    {secondary && <div className="text-[11px] text-muted">{secondary}</div>}
                    <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-ink-soft">
                      <Users className="size-3" aria-hidden /> {t('country.population', { n: formatCompact(city.population, lang) })}
                    </div>
                    {landmarkLabel && (
                      <div className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-ink-soft">
                        <MapPin className="size-3 shrink-0" aria-hidden /> {landmarkLabel}
                      </div>
                    )}
                  </div>
                </Link>
                </li>
              )
            })}
          </ul>
          <p className="mt-3 text-[11px] text-muted">{t('country.citiesSource')}</p>
        </>
      )}
    </Card>
  )
}

/** Country hero: the country's primary landmark photo, credited; a clean flag panel when none is available. */
export function CountryHero({ countryCode, countryName, landmark }: { countryCode: string; countryName: string; landmark: LandmarkProfile | null }) {
  const { t, lang } = useI18n()
  if (landmark?.image) {
    const label = (landmark.primary ? landmarkName(landmark.primary, lang) : null) ?? countryName
    return (
      <SmartImage
        variant="hero"
        zoomable
        image={{ ...landmark.image, title: label }}
        alt={`${label} — ${countryName}`}
        fallback={<Flag code={countryCode} className="!h-16 !w-24" />}
        overlay={
          <div className="bg-gradient-to-t from-black/60 to-transparent px-4 pt-10 pb-2">
            <div className="flex items-center gap-1.5 text-sm font-medium text-white drop-shadow">
              <MapPin className="size-4" aria-hidden />
              {label}
              {landmark.status === 'curated' && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-white/20 px-1.5 text-[10px] font-bold" title={t('landmark.curatedHint')}>
                  <BadgeCheck className="size-3" aria-hidden /> {t('landmark.curated')}
                </span>
              )}
            </div>
            <CreditLine credit={landmark.image} tone="light" />
          </div>
        }
      />
    )
  }
  return (
    <div className="logo-tile flex h-44 flex-col items-center justify-center gap-2 sm:h-56">
      <Flag code={countryCode} className="!h-16 !w-24 shadow-pop" />
      <span className="inline-flex items-center gap-1 text-xs text-white/85">
        {landmark ? (
          t('landmark.none')
        ) : (
          <>
            <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> {t('landmark.matching')}
          </>
        )}
      </span>
    </div>
  )
}

export function CountryPage() {
  const { code = '' } = useParams()
  const { t, lang } = useI18n()
  const q = useCountry(code.toUpperCase())

  if (q.isError && q.error instanceof ApiError && q.error.status === 404) return <NotFoundPage />

  return (
    <Container className="pt-8">
      <Link to="/explore" className="mb-4 inline-flex items-center gap-1 text-[13px] font-bold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> {t('nav.explore')}
      </Link>

      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : (
        (() => {
          const { country, media } = q.data
          const name = lang === 'zh' ? country.name.zh : country.name.en
          const capitalName = (lang === 'zh' ? media?.capital?.nameZh : media?.capital?.nameEn) ?? country.capital[0] ?? name
          return (
            <div className="space-y-5">
              <Card className="overflow-hidden">
                <CountryHero countryCode={country.code} countryName={name} landmark={q.data.landmark} />
                <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <Eyebrow icon={<Earth />}>{t(continentLabel[country.continent])}</Eyebrow>
                    <h1 className="mt-3 flex items-center gap-3 text-3xl font-normal text-ink">
                      <Flag code={country.code} className="!h-6 !w-8" />
                      {name}
                    </h1>
                    <p className="mt-1 text-sm text-ink-soft">{lang === 'zh' ? `${country.name.officialZh} · ${country.name.en}` : country.name.officialEn}</p>
                  </div>
                  <ButtonLink to={`/guides/${country.code}`} variant="secondary" icon={<BookOpen className="size-4" />}>
                    {t('country.openGuide')}
                  </ButtonLink>
                </div>
                {q.data.landmark?.primary && (
                  <div className="border-t border-line px-5 py-3.5">
                    <div className="mb-2 text-[11px] font-bold text-ink-soft">{t('landmark.iconic')}</div>
                    <ul className="flex flex-wrap gap-1.5">
                      {[q.data.landmark.primary, ...q.data.landmark.secondary].map((l, i) => (
                        <li key={l.qid}>
                          <a
                            href={`https://www.wikidata.org/wiki/${l.qid}`}
                            target="_blank"
                            rel="noreferrer"
                            className={
                              i === 0
                                ? 'inline-flex items-center gap-1 rounded-full bg-sage-500 px-3 py-1 text-xs font-bold text-white'
                                : 'inline-flex items-center gap-1 rounded-full bg-sage-100 px-3 py-1 text-xs font-bold text-forest-700 hover:bg-sage-200'
                            }
                          >
                            <MapPin className="size-3" aria-hidden />
                            {landmarkName(l, lang) ?? t('country.landmarkUnnamed')}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Card>

              <Card className="p-5">
                <CardTitle icon={<Info />}>{t('country.facts')}</CardTitle>
                <Facts country={country} media={media} />
                <p className="mt-3 text-[11px] text-muted">
                  {t('explore.dataSource')}{' '}
                  <a href={q.data.source.url} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">
                    {q.data.source.name}
                  </a>{' '}
                  ({q.data.source.licence})
                </p>
              </Card>

              <div className="grid gap-5 lg:grid-cols-5">
                <div className="lg:col-span-3">
                  <CountryIntro code={country.code} />
                </div>
                <div className="lg:col-span-2">
                  <WeatherCard latlng={media?.capital?.latlng ?? null} placeName={capitalName} />
                </div>
              </div>

              <Cities code={country.code} />

              <CountryPlaces code={country.code} />
            </div>
          )
        })()
      )}
    </Container>
  )
}
