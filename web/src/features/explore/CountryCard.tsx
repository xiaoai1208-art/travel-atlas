import { Link } from 'react-router'
import { Landmark, MapPin } from 'lucide-react'
import { Flag } from '../../components/ui/Flag'
import { SmartImage } from '../../components/ui/SmartImage'
import { useI18n } from '../../i18n/I18nProvider'
import { continentLabel } from './labels'
import type { Country, CountryMedia, LandmarkProfile } from './types'
import { landmarkName } from './landmarkName'

export function CountryCard({ country, media, landmark }: { country: Country; media: CountryMedia | undefined; landmark: LandmarkProfile | undefined }) {
  const { t, lang } = useI18n()
  const primary = lang === 'zh' ? country.name.zh : country.name.en
  const secondary = lang === 'zh' ? country.name.en : null
  const capital = lang === 'zh' ? (media?.capital?.nameZh ?? country.capital[0]) : country.capital[0]
  const image = landmark?.image ?? null
  const landmarkLabel = landmark?.primary ? landmarkName(landmark.primary, lang) : null

  return (
    <article className="group relative overflow-hidden rounded-card border border-line bg-surface shadow-card transition-shadow hover:shadow-pop">
      <Link to={`/explore/country/${country.code}`} className="block focus-visible:outline-offset-[-2px]">
        {/* Only the country's own landmark photo is shown; otherwise a clean flag placeholder — never an unrelated picture. */}
        <SmartImage
          variant="card"
          image={image ? { ...image, title: landmarkLabel } : null}
          alt={landmarkLabel ? `${landmarkLabel} — ${primary}` : primary}
          fallback={<Flag code={country.code} className="!h-10 !w-14" />}
        />
        <div className="px-4 pt-3 pb-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sage-100 px-2.5 py-0.5 text-[11px] font-bold text-forest-700">
            <Flag code={country.code} className="!h-3 !w-4" />
            {t(continentLabel[country.continent])}
          </span>
          <h3 className="mt-2 text-base font-medium text-ink">{primary}</h3>
          {secondary && <p className="text-xs text-muted">{secondary}</p>}
          <p className="mt-1.5 flex items-center gap-1 text-xs text-ink-soft">
            <Landmark className="size-3.5" aria-hidden />
            {capital ?? t('data.unavailable')}
          </p>
          {landmarkLabel && image && (
            <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-ink-soft">
              <MapPin className="size-3.5 shrink-0" aria-hidden />
              {landmarkLabel}
            </p>
          )}
        </div>
      </Link>
    </article>
  )
}
