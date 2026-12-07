import type { ReactNode } from 'react'
import { BadgeCheck, MapPin } from 'lucide-react'
import { CreditLine, RemoteImage } from '../../components/ui/CommonsImage'
import { useI18n } from '../../i18n/I18nProvider'
import type { Lang } from '../../i18n/I18nProvider'
import { categoryLabel } from '../planner/labels'
import { reviewsUrl } from './poiLabels'
import type { Place } from '../planner/types'

type Named = { id: string; name: { zh: string | null; en: string | null }; description: { zh: string | null; en: string | null } }

export const nameOf = (p: Named, lang: Lang) => (lang === 'zh' ? (p.name.zh ?? p.name.en) : (p.name.en ?? p.name.zh)) ?? p.id
/** Only in the page's language: a Chinese page never shows an English sentence (and vice versa). */
export const descOf = (p: Named, lang: Lang) => (lang === 'zh' ? p.description.zh : p.description.en) ?? null

/** Source links for a Wikidata place: the item, its Wikipedia article and official website when known. */
export function PlaceLinks({
  p,
  reviews,
}: {
  p: { sourceUrl: string; wikipedia: { zh: string | null; en: string | null }; website?: string | null }
  /** Name (+ address) to open in Google Maps for reviews. */
  reviews?: string
}) {
  const { t, lang } = useI18n()
  const wiki = lang === 'zh' ? (p.wikipedia.zh ?? p.wikipedia.en) : (p.wikipedia.en ?? p.wikipedia.zh)
  return (
    <div className="relative z-10 mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-muted">
      {reviews && (
        <a href={reviewsUrl(reviews)} target="_blank" rel="noreferrer" className="font-bold text-forest-700 underline hover:text-ink">
          {t('nearby.reviews')}
        </a>
      )}
      <a href={p.sourceUrl} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">Wikidata</a>
      {wiki && <a href={wiki} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">{t('place.wikipedia')}</a>}
      {p.website && <a href={p.website} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">{t('place.website')}</a>}
    </div>
  )
}

/** A real attraction: photo (credited), names, short description, categories, links. */
export function AttractionCard({ p, showDistance = true, action }: { p: Place; showDistance?: boolean; action?: ReactNode }) {
  const { t, lang } = useI18n()
  const name = nameOf(p, lang)
  const other = lang === 'zh' && p.name.en && p.name.en !== name ? p.name.en : null
  const desc = descOf(p, lang)
  return (
    <li className="flex min-w-0 gap-3 rounded-xl border border-line bg-surface p-3">
      <RemoteImage src={p.image?.url} alt={name} className="aspect-square w-20 shrink-0 rounded-lg" placeholder={<MapPin className="size-5" />} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-1 text-sm font-medium text-ink">
          <span className="line-clamp-2">{name}</span>
          {p.whs && (
            <span title={t('place.whs')} className="mt-0.5 shrink-0 text-forest-700">
              <BadgeCheck className="size-3.5" aria-label={t('place.whs')} />
            </span>
          )}
        </div>
        {other && <div className="truncate text-[11px] text-muted">{other}</div>}
        {desc && <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-soft">{desc}</p>}
        <div className="mt-1 flex flex-wrap gap-1">
          {p.categories.slice(0, 2).map((c) => (
            <span key={c} className="rounded-full bg-sage-100 px-2 py-0.5 text-[10px] font-bold text-forest-700">{t(categoryLabel[c])}</span>
          ))}
          {showDistance && <span className="text-[10px] text-muted">{t('place.fromCentre', { km: p.distanceFromCentreKm.toFixed(1) })}</span>}
        </div>
        <PlaceLinks p={p} reviews={[p.name.en ?? name, p.address].filter(Boolean).join(', ')} />
        {p.image && <CreditLine credit={p.image} className="mt-0.5 !text-[10px]" />}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </li>
  )
}
