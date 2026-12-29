import { cn } from '../../lib/cn'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { BedDouble, Clock, Coffee, ExternalLink, Globe, Landmark, MapPin, Phone, Sparkles, Star, UtensilsCrossed } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { ErrorState, LoadingState } from '../../components/ui/States'
import { Tabs } from '../../components/ui/Tabs'
import { useI18n } from '../../i18n/I18nProvider'
import { useAssistantStatus } from '../assistant/queries'
import type { Place } from '../planner/types'
import { PlaceLinks, descOf, nameOf } from './PlaceCards'
import { cuisinesOf, poiType, readableHours, reviewsUrl } from './poiLabels'
import { useAiPicks, usePois } from './queries'
import type { PlaceTarget } from './queries'
import type { AiPicksResult, Poi, PoiKind } from './types'

const PAGE = 15

function PoiRow({ p, action }: { p: Poi; action?: ReactNode }) {
  const { t, lang } = useI18n()
  const type = poiType(p, lang)
  return (
    <li className="flex min-w-0 items-start gap-3 border-b border-line py-3 last:border-0">
      <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-sm font-medium text-ink">{p.name}</span>
        {type && <span className="rounded-full bg-sage-100 px-2 py-0.5 text-xs font-bold text-forest-700">{type}</span>}
        {p.stars && (
          <span className="inline-flex items-center gap-0.5 text-xs text-ink-soft" title={t('nearby.starsHint')}>
            {p.stars} <Star className="size-3" aria-label={t('nearby.stars')} />
          </span>
        )}
        {p.brand && <span className="rounded-full border border-line px-2 py-0.5 text-xs text-muted">{t('nearby.chain')}</span>}
      </div>
      {cuisinesOf(p.cuisine, lang) && <div className="mt-0.5 text-xs text-ink-soft">{cuisinesOf(p.cuisine, lang)}</div>}
      <div className="mt-1 space-y-0.5 text-xs text-muted">
        <div className="flex items-start gap-1">
          <MapPin className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span className="min-w-0">
            {p.address ?? t('place.addressUnavailable')}
            {p.distanceM != null && ` · ${t('place.fromCentre', { km: (p.distanceM / 1000).toFixed(1) })}`}
          </span>
        </div>
        {(p.kind !== 'stay' || p.openingHours) && (
        <div className="flex items-start gap-1">
          <Clock className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{p.openingHours ? `${readableHours(p.openingHours, lang)} ${t('nearby.hoursNote')}` : t('nearby.hoursUnavailable')}</span>
        </div>
        )}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
        {p.website && (
          <a href={p.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline hover:text-ink-soft">
            <Globe className="size-3" /> {t('place.website')}
          </a>
        )}
        {p.phone && (
          <a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-0.5 underline hover:text-ink-soft">
            <Phone className="size-3" /> {p.phone}
          </a>
        )}
        <a href={reviewsUrl(p.name, p.address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-bold text-forest-700 underline hover:text-ink">
          <Star className="size-3" /> {t('nearby.reviews')}
        </a>
        {p.osmUrl && (
          <a href={p.osmUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline hover:text-ink-soft">
            OpenStreetMap <ExternalLink className="size-3" />
          </a>
        )}
        {p.wikidataId && (
          <a href={`https://www.wikidata.org/wiki/${p.wikidataId}`} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">
            Wikidata
          </a>
        )}
      </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </li>
  )
}

function AiBox({ result, items, renderAction }: { result: AiPicksResult; items: Poi[]; renderAction?: (p: Poi) => ReactNode }) {
  const { t } = useI18n()
  const byId = new Map(items.map((p) => [p.id, p]))
  return (
    <div className="mb-4 rounded-xl border border-sage-200 bg-sage-50 p-4">
      <div className="mb-2 flex items-center gap-1.5 text-sm font-bold text-forest-700">
        <Sparkles className="size-4" aria-hidden /> {t('nearby.aiTitle')}
      </div>
      {result.summary && <p className="mb-3 text-sm leading-6 text-ink">{result.summary}</p>}
      {result.picks.length === 0 ? (
        <p className="text-sm text-muted">{t('nearby.aiNone')}</p>
      ) : (
        <ol className="space-y-2">
          {result.picks.map((p, i) => {
            const poi = p.source === 'geoapify' ? byId.get(p.ref) : undefined
            return (
              <li key={p.id} className="flex gap-2.5">
                <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-sage-500 text-xs font-bold text-white">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-ink">
                    {p.name}
                    {poi?.distanceM != null && <span className="ml-1.5 text-xs font-normal text-muted">{t('place.fromCentre', { km: (poi.distanceM / 1000).toFixed(1) })}</span>}
                  </div>
                  <p className="text-[12px] leading-5 text-ink-soft">{p.reason}</p>
                </div>
                {poi && renderAction && <div className="shrink-0">{renderAction(poi)}</div>}
              </li>
            )
          })}
        </ol>
      )}
      {result.mustTry.length > 0 && (
        <div className="mt-4">
          <div className="mb-1.5 text-xs font-bold text-ink-soft">{t('nearby.mustTry')}</div>
          <ul className="flex flex-wrap gap-1.5">
            {result.mustTry.map((d) => (
              <li key={d.name} className="rounded-lg bg-surface px-2.5 py-1.5 text-[12px] text-ink shadow-card" title={d.note}>
                <span className="font-medium">{d.name}</span>
                {d.note && <span className="text-muted"> — {d.note}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-muted">{t('nearby.mustTryNote')}</p>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">{t('nearby.aiNote', { provider: result.provider, model: result.model })}</p>
    </div>
  )
}

function SetupNote() {
  const { t } = useI18n()
  return (
    <div className="mb-4 rounded-xl border border-dashed border-line p-4 text-sm text-ink-soft">
      <p className="font-medium text-ink">{t('nearby.setupTitle')}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-[12px]">
        <li>
          {t('nearby.setup1')}{' '}
          <a href="https://myprojects.geoapify.com/" target="_blank" rel="noreferrer" className="underline">myprojects.geoapify.com</a>
        </li>
        <li>{t('nearby.setup2')}</li>
        <li>
          {t('nearby.setup3')} <code className="rounded bg-sage-100 px-1">GEOAPIFY_API_KEY=…</code>
        </li>
        <li>{t('nearby.setup4')}</li>
      </ol>
    </div>
  )
}

/** Wikidata food places — shown when Geoapify is not set up yet. */
function WikidataFood({ food }: { food: Place[] }) {
  const { t, lang } = useI18n()
  if (food.length === 0) return <p className="text-sm text-muted">{t('place.noFood')}</p>
  return (
    <ul>
      {food.map((p) => (
        <li key={p.id} className="min-w-0 border-b border-line py-2.5 last:border-0">
          <div className="text-sm font-medium text-ink">{nameOf(p, lang)}</div>
          {descOf(p, lang) && <p className="text-xs text-ink-soft">{descOf(p, lang)}</p>}
          <PlaceLinks p={p} />
        </li>
      ))}
    </ul>
  )
}

type Results = Partial<Record<PoiKind, AiPicksResult>>

function KindList({
  target,
  kind,
  wikidataFood,
  result,
  onResult,
  renderAction,
}: {
  target: PlaceTarget
  kind: PoiKind
  wikidataFood: Place[] | undefined
  result: AiPicksResult | undefined
  onResult: (r: AiPicksResult) => void
  renderAction?: (p: Poi) => ReactNode
}) {
  const { t, lang } = useI18n()
  const q = usePois(target, kind, lang)
  const status = useAssistantStatus()
  const ai = useAiPicks(target)
  const [limit, setLimit] = useState(PAGE)
  // Food: only places marked as serving a diet (vegetarian / vegan / halal in OpenStreetMap).
  const [diet, setDiet] = useState<'' | 'vegetarian' | 'vegan' | 'halal'>('')
  const aiReady = status.data?.configured
  const canAi = aiReady && q.data && (q.data.configured || kind === 'sights' || kind === 'food')

  const runAi = () =>
    ai.mutate({ kind, lang }, { onSuccess: onResult })

  if (q.isPending) return <LoadingState slow label={t('nearby.loading')} />
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
  const shown = diet ? q.data.items.filter((p) => p.diet?.includes(diet) || (diet === 'vegetarian' && p.diet?.includes('vegan'))) : q.data.items

  return (
    <div>
      {canAi && !result && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Button size="sm" icon={<Sparkles className="size-3.5" />} loading={ai.isPending} onClick={runAi}>
            {ai.isPending ? t('nearby.aiWorking') : t('nearby.aiButton')}
          </Button>
          <span className="text-xs text-muted">{t('nearby.aiHint')}</span>
        </div>
      )}
      {ai.isError && !result && <p className="mb-3 text-xs text-danger">{ai.error.message}</p>}
      {result && <AiBox result={result} items={q.data.items} renderAction={renderAction} />}

      {!q.data.configured ? (
        <>
          <SetupNote />
          {kind === 'food' && wikidataFood && (
            <>
              <p className="mb-1 text-xs font-bold text-ink-soft">{t('nearby.wikidataFallback')}</p>
              <WikidataFood food={wikidataFood} />
            </>
          )}
        </>
      ) : q.data.items.length === 0 ? (
        <p className="text-sm text-muted">{t('nearby.none')}</p>
      ) : (
        <>
          {(kind === 'food' || kind === 'cafe') && (
            <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label={t('nearby.dietFilter')}>
              {(['', 'vegetarian', 'vegan', 'halal'] as const).map((d) => (
                <button
                  key={d || 'all'}
                  type="button"
                  aria-pressed={diet === d}
                  onClick={() => {
                    setDiet(d)
                    setLimit(PAGE)
                  }}
                  className={cn('rounded-full px-2.5 py-1 text-xs font-bold', diet === d ? 'bg-sage-500 text-white' : 'bg-sage-100 text-forest-700 hover:bg-sage-200')}
                >
                  {t(d ? (`nearby.diet.${d}` as const) : 'nearby.diet.all')}
                </button>
              ))}
            </div>
          )}
          {diet && shown.length === 0 && <p className="text-sm text-muted">{t('nearby.dietNone')}</p>}
          <ul>
            {shown.slice(0, limit).map((p) => (
              <PoiRow key={p.id} p={p} action={renderAction?.(p)} />
            ))}
          </ul>
          {limit < shown.length && (
            <div className="mt-3 flex justify-center">
              <Button size="sm" variant="secondary" onClick={() => setLimit((n) => n + PAGE)}>
                {t('explore.showMore', { n: shown.length - limit })}
              </Button>
            </div>
          )}
          <p className="mt-3 text-xs text-muted">
            {t('nearby.source')}{' '}
            <a href={q.data.source.url} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">Geoapify</a> · {q.data.source.attribution}
          </p>
        </>
      )}
    </div>
  )
}

/** Eat, drink, sleep, see: real places around a city, with optional AI picks from those real lists. */
export function NearbyPanel({
  target,
  wikidataFood,
  kinds = ['food', 'cafe', 'stay', 'sights'],
  title,
  renderAction,
}: {
  target: PlaceTarget
  wikidataFood: Place[] | undefined
  kinds?: PoiKind[]
  title?: string
  renderAction?: (p: Poi) => ReactNode
}) {
  const { t } = useI18n()
  const [kind, setKind] = useState<PoiKind>(kinds[0])
  // AI picks survive switching tabs (each costs a request on the free AI plan).
  const [results, setResults] = useState<Results>({})
  const icon = { food: <UtensilsCrossed />, cafe: <Coffee />, stay: <BedDouble />, sights: <Landmark /> }[kind]
  const labels: Record<PoiKind, string> = { food: t('nearby.food'), cafe: t('nearby.cafe'), stay: t('nearby.stay'), sights: t('nearby.sights') }
  return (
    <Card className="p-5">
      <CardTitle icon={icon}>{title ?? t('nearby.title')}</CardTitle>
      {kinds.length > 1 && (
        <div className="mb-4">
          <Tabs items={kinds.map((k) => ({ key: k, label: labels[k] }))} value={kind} onChange={setKind} ariaLabel={title ?? t('nearby.title')} />
        </div>
      )}
      <KindList
        key={`${target.key}-${kind}`}
        target={target}
        kind={kind}
        wikidataFood={wikidataFood}
        result={results[kind]}
        onResult={(r) => setResults((prev) => ({ ...prev, [r.kind]: r }))}
        renderAction={renderAction}
      />
    </Card>
  )
}
