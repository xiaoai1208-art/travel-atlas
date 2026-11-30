import { useMemo, useState } from 'react'
import { MapPin, Search, X } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { SelectField } from '../../components/ui/Field'
import { Flag } from '../../components/ui/Flag'
import { useI18n } from '../../i18n/I18nProvider'
import { ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useCountries, usePopularCities } from '../explore/queries'
import type { PopularCity } from '../explore/types'
import { searchCities } from './queries'
import type { CityResult, Destination } from './types'

/** Search radius for a popular city, by population (same thresholds as the landmark search). */
const radiusFor = (population: number) => (population > 3_000_000 ? 12 : population > 500_000 ? 8 : 5)

export function DestinationPicker({ value, onChange, error }: { value: Destination | null; onChange: (d: Destination | null) => void; error?: string }) {
  const { t, lang } = useI18n()
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<CityResult[] | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [country, setCountry] = useState('')
  const countries = useCountries()
  const cities = usePopularCities(country)
  const sorted = useMemo(
    () => [...(countries.data?.countries ?? [])].sort((a, b) => (lang === 'zh' ? a.name.zh.localeCompare(b.name.zh, 'zh-Hans-CN') : a.name.en.localeCompare(b.name.en))),
    [countries.data, lang],
  )

  async function run() {
    if (q.trim().length < 2) {
      setSearchError(t('planner.dest.tooShort'))
      return
    }
    setBusy(true)
    setSearchError(null)
    try {
      setResults(await searchCities(q.trim(), lang))
    } catch (e) {
      setSearchError(e instanceof ApiError && e.status === 0 ? e.message : t('planner.dest.searchFailed'))
    } finally {
      setBusy(false)
    }
  }

  function pickPopular(c: PopularCity) {
    const name = (lang === 'zh' ? (c.name.zh ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? c.wikidataId
    const ctry = sorted.find((x) => x.code === country)
    onChange({
      name,
      displayName: ctry ? `${name}, ${lang === 'zh' ? ctry.name.zh : ctry.name.en}` : name,
      countryCode: country,
      latlng: c.latlng,
      radiusKm: radiusFor(c.population),
      osmUrl: null,
      wikidataId: c.wikidataId,
    })
  }

  if (value) {
    return (
      <div className="flex items-start justify-between gap-3 rounded-xl border border-sage-300 bg-sage-100/60 px-3 py-2.5">
        <div className="flex min-w-0 items-start gap-2">
          {value.countryCode ? <Flag code={value.countryCode} className="mt-0.5 shrink-0" /> : <MapPin className="mt-0.5 size-4 shrink-0 text-forest-700" aria-hidden />}
          <div className="min-w-0">
            <div className="font-bold text-ink">{value.name}</div>
            <div className="truncate text-xs text-ink-soft">{value.displayName}</div>
            <div className="text-[11px] text-muted">{t('planner.dest.radius', { km: value.radiusKm })}</div>
          </div>
        </div>
        <Button variant="secondary" size="sm" icon={<X className="size-3.5" />} onClick={() => onChange(null)}>
          {t('planner.dest.change')}
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input
          className={cn('field-control flex-1', error && 'border-danger')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void run()
            }
          }}
          placeholder={t('planner.dest.placeholder')}
          aria-label={t('planner.dest.label')}
          aria-invalid={Boolean(error) || undefined}
        />
        <Button type="button" icon={<Search className="size-4" />} loading={busy} onClick={() => void run()}>
          {t('planner.dest.search')}
        </Button>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
      {searchError && <p className="text-xs text-danger" role="alert">{searchError}</p>}
      {results && (
        <div>
          {results.length === 0 ? (
            <p className="text-xs text-ink-soft">{t('planner.dest.none')}</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
              {results.map((r) => (
                <li key={`${r.osmUrl}-${r.wikidataId}`}>
                  <button type="button" onClick={() => onChange(r)} className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-sage-100/60">
                    {r.countryCode ? <Flag code={r.countryCode} className="mt-0.5 shrink-0" /> : <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />}
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-ink">{r.name}</span>
                      <span className="block truncate text-xs text-ink-soft">{r.displayName}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-[11px] text-muted">{t('planner.dest.osm')}</p>
        </div>
      )}
      <div className="rounded-xl bg-page px-3 py-3">
        <div className="mb-2 text-xs font-bold text-ink">{t('planner.dest.recommend')}</div>
        <SelectField label={t('planner.dest.country')} value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="">{t('planner.dest.chooseCountry')}</option>
          {sorted.map((c) => (
            <option key={c.code} value={c.code}>
              {lang === 'zh' ? c.name.zh : c.name.en}
            </option>
          ))}
        </SelectField>
        {country && (
          <div className="mt-2">
            {cities.isLoading && <p className="text-xs text-ink-soft">{t('planner.dest.loadingCities')}</p>}
            {cities.isError && <p className="text-xs text-danger">{t('planner.dest.citiesFailed')}</p>}
            {cities.data && cities.data.cities.length === 0 && <p className="text-xs text-ink-soft">{t('planner.dest.noCities')}</p>}
            {cities.data && cities.data.cities.length > 0 && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {cities.data.cities.map((c) => (
                    <button
                      key={c.wikidataId}
                      type="button"
                      onClick={() => pickPopular(c)}
                      className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-bold text-ink hover:border-sage-300 hover:bg-sage-100"
                    >
                      {(lang === 'zh' ? (c.name.zh ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? c.wikidataId}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-muted">{t('planner.dest.citiesSource')}</p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
