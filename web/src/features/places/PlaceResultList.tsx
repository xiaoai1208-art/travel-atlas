import { useState } from 'react'
import { Link } from 'react-router'
import { ChevronDown, ChevronRight, MapPin } from 'lucide-react'
import { Flag } from '../../components/ui/Flag'
import { useI18n } from '../../i18n/I18nProvider'
import { useCountries } from '../explore/queries'
import { placeTypeLabel } from './labels'
import type { GeoPlace } from './types'

const SMALL = new Set(['village', 'hamlet', 'neighbourhood', 'quarter', 'suburb', 'locality', 'isolated_dwelling'])

/**
 * Small places with no Wikidata entry go under "more places with this name" whenever a better-known
 * place matches too — so "Puchong" shows the Malaysian town, not a village of the same name first.
 */
export function splitResults(results: GeoPlace[]): { main: GeoPlace[]; minor: GeoPlace[] } {
  const known = results.some((r) => r.wikidataId)
  if (!known) return { main: results, minor: [] }
  const main: GeoPlace[] = []
  const minor: GeoPlace[] = []
  for (const r of results) (!r.wikidataId && SMALL.has(r.placeType) ? minor : main).push(r)
  return { main, minor }
}

function Row({ p, to }: { p: GeoPlace; to: string }) {
  const { t, lang } = useI18n()
  const countries = useCountries()
  const country = p.countryCode ? countries.data?.countries.find((c) => c.code === p.countryCode) : undefined
  const countryName = country ? (lang === 'zh' ? country.name.zh : country.name.en) : null
  // Show the other-language name too, so a search for "Puchong" recognises "蒲种".
  const alt = p.nameEn && p.nameEn !== p.name ? p.nameEn : null
  return (
    <li>
      <Link to={to} className="group flex items-center gap-3 py-2.5 hover:bg-sage-50">
        {p.countryCode ? <Flag code={p.countryCode} className="!h-4 !w-6 shrink-0" /> : <MapPin className="size-4 shrink-0 text-muted" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm font-medium text-ink">
            <span>{p.name}</span>
            {alt && <span className="text-ink-soft">· {alt}</span>}
            <span className="rounded-full bg-sage-100 px-2 py-0.5 text-[10px] font-bold text-forest-700">{placeTypeLabel(p.placeType, t)}</span>
            {countryName && <span className="text-xs font-bold text-ink-soft">{countryName}</span>}
          </div>
          <div className="truncate text-[11px] text-muted">{p.displayName}</div>
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted group-hover:text-ink" aria-hidden />
      </Link>
    </li>
  )
}

export function PlaceResultList({ results, linkFor }: { results: GeoPlace[]; linkFor: (p: GeoPlace) => string }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const { main, minor } = splitResults(results)
  return (
    <>
      <ul className="divide-y divide-line">
        {main.map((p) => (
          <Row key={`${p.osmType}${p.osmId}`} p={p} to={linkFor(p)} />
        ))}
      </ul>
      {minor.length > 0 && (
        <div className="mt-2">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex items-center gap-1 text-xs font-bold text-ink-soft hover:text-ink"
          >
            <ChevronDown className={open ? 'size-3.5 rotate-180 transition-transform' : 'size-3.5 transition-transform'} aria-hidden />
            {t('places.moreSameName', { n: minor.length })}
          </button>
          {open && (
            <ul className="mt-1 divide-y divide-line">
              {minor.map((p) => (
                <Row key={`${p.osmType}${p.osmId}`} p={p} to={linkFor(p)} />
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  )
}
