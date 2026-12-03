import { BedDouble, Landmark, UtensilsCrossed } from 'lucide-react'
import { Card, CardTitle } from '../../components/ui/Card'
import { CreditLine, RemoteImage } from '../../components/ui/CommonsImage'
import { ErrorState, LoadingState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import { AttractionCard, PlaceLinks, descOf, nameOf } from '../places/PlaceCards'
import { useCountryPlaces } from './queries'

/** Country-wide attractions and signature dishes (Wikidata); accommodation honestly marked as not yet available. */
export function CountryPlaces({ code }: { code: string }) {
  const { t, lang } = useI18n()
  const q = useCountryPlaces(code)
  return (
    <>
      <Card className="p-5">
        <CardTitle icon={<Landmark />}>{t('country.attractions')}</CardTitle>
        {q.isPending ? (
          <LoadingState slow label={t('country.attractionsLoading')} />
        ) : q.isError ? (
          <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
        ) : q.data.attractions.length === 0 ? (
          <p className="text-sm text-muted">{t('place.noAttractions')}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {q.data.attractions.map((p) => (
              <AttractionCard key={p.id} p={p} showDistance={false} />
            ))}
          </ul>
        )}
        <p className="mt-3 text-[11px] text-muted">{t('country.attractionsSource')}</p>
      </Card>

      {q.data && (
        <Card className="p-5">
          <CardTitle icon={<UtensilsCrossed />}>{t('country.dishes')}</CardTitle>
          {q.data.dishesError ? (
            <p className="text-sm text-warning">{t('country.dishesError')}</p>
          ) : q.data.dishes.length === 0 ? (
            <p className="text-sm text-muted">{t('country.noDishes')}</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {q.data.dishes.map((d) => {
                const name = nameOf(d, lang)
                const other = lang === 'zh' && d.name.en && d.name.en !== name ? d.name.en : null
                const desc = descOf(d, lang)
                return (
                  <li key={d.id} className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface">
                    <RemoteImage src={d.image?.url} alt={name} className="aspect-[16/10] w-full" placeholder={<UtensilsCrossed className="size-5" />} />
                    <div className="px-3 py-2.5">
                      <div className="text-sm font-medium text-ink">{name}</div>
                      {other && <div className="truncate text-[11px] text-muted">{other}</div>}
                      {desc && <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-soft">{desc}</p>}
                      <PlaceLinks p={d} />
                      {d.image && <CreditLine credit={d.image} className="mt-0.5 !text-[10px]" />}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="mt-3 text-[11px] text-muted">{t('country.dishesSource')}</p>
        </Card>
      )}

      <Card className="p-5">
        <CardTitle icon={<BedDouble />}>{t('country.stay')}</CardTitle>
        <p className="text-sm text-muted">{t('country.stayUnavailable')}</p>
      </Card>
    </>
  )
}
