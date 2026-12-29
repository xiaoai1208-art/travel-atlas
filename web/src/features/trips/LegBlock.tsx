import { Bus, CarTaxiFront, Footprints, Ship, TrainFront, TramFront } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'
import { cn } from '../../lib/cn'
import { formatNumber } from '../../lib/format'
import type { DayLeg, RideStep } from './types'

const RIDE_LABEL: Record<RideStep['mode'], MessageKey> = {
  subway: 'leg.mode.subway',
  rail: 'leg.mode.rail',
  tram: 'leg.mode.tram',
  bus: 'leg.mode.bus',
  ferry: 'leg.mode.ferry',
  cable: 'leg.mode.cable',
  other: 'leg.mode.other',
}
const WHY: Record<DayLeg['dir']['why'], MessageKey> = {
  near: 'leg.why.near',
  faster: 'leg.why.faster',
  similar: 'leg.why.similar',
  no_transit: 'leg.why.no_transit',
  far: 'leg.why.far',
  no_lookup: 'leg.why.no_lookup',
}

function RideIcon({ mode, className }: { mode: RideStep['mode']; className?: string }) {
  if (mode === 'bus') return <Bus className={className} aria-hidden />
  if (mode === 'tram') return <TramFront className={className} aria-hidden />
  if (mode === 'ferry') return <Ship className={className} aria-hidden />
  return <TrainFront className={className} aria-hidden />
}

/** "701 m" under a kilometre, "3.4 km" above. */
function useDistance() {
  const { lang } = useI18n()
  return (meters: number) => (meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${formatNumber(Math.round(meters / 100) / 10, lang, 1)} km`)
}

/**
 * How to get to the next place, printed in the handbook: the recommended way with the reason, the
 * distance and time, and for public transport every step (walk to the station, line and direction,
 * where to get off, changes). `toLabel`: the destination as the page names it (in the page's language).
 */
export function LegBlock({ leg, toLabel, className, gapMin }: { leg: DayLeg; toLabel?: string; className?: string; gapMin?: number }) {
  const { t, lang } = useI18n()
  const dist = useDistance()
  const d = leg.dir
  const tr = d.transit
  const firstRide = tr?.steps.find((s): s is RideStep => s.kind === 'ride')
  let head: ReactNode
  if (d.pick === 'walk' && d.walk) {
    head = (
      <>
        <Footprints className="size-3.5 shrink-0" aria-hidden />
        <span>{t(d.walk.estimated ? 'leg.walkEstimated' : 'leg.walk', { dist: dist(d.walk.meters), min: d.walk.min })}</span>
      </>
    )
  } else if (d.pick === 'transit' && tr) {
    head = (
      <>
        {firstRide ? <RideIcon mode={firstRide.mode} className="size-3.5 shrink-0" /> : <TrainFront className="size-3.5 shrink-0" aria-hidden />}
        <span>
          {t('leg.transit', { min: tr.min })}
          {tr.transfers > 0 ? ` · ${t('leg.transfers', { n: tr.transfers })}` : ` · ${t('leg.noTransfer')}`}
        </span>
      </>
    )
  } else {
    head = (
      <>
        <CarTaxiFront className="size-3.5 shrink-0" aria-hidden />
        <span>{d.drive ? t('leg.taxi', { dist: `${formatNumber(d.drive.km, lang, 1)} km`, min: d.drive.min }) : t('leg.taxiUnknown')}</span>
      </>
    )
  }
  // The way shown takes longer than the timetable leaves: said, so the times after it are read as later.
  const takes = d.pick === 'walk' ? d.walk?.min : d.pick === 'transit' ? tr?.min : d.drive?.min
  const late = gapMin !== undefined && takes !== undefined && takes > Math.max(0, gapMin) + 5 ? takes - Math.max(0, gapMin) : 0
  // The other way, for comparison.
  const other =
    d.pick === 'transit' && d.walk
      ? t(d.walk.estimated ? 'leg.orWalkEstimated' : 'leg.orWalk', { min: d.walk.min })
      : d.pick === 'walk' && tr
        ? t('leg.orTransit', { min: tr.min })
        : d.pick === 'taxi' && d.walk
          ? t(d.walk.estimated ? 'leg.orWalkEstimated' : 'leg.orWalk', { min: d.walk.min })
          : null
  return (
    <div className={cn('handbook-avoid rounded-xl border border-sage-200 bg-sage-50/60 px-3 py-2 text-[11.5px] leading-relaxed text-ink', className)}>
      <div className="flex flex-wrap items-center gap-x-1.5 font-bold text-forest-700">
        <span className="rounded-full bg-sage-500 px-1.5 py-px text-[9.5px] font-bold text-white">{t('leg.recommended')}</span>
        {head}
      </div>
      <div className="mt-0.5 text-[10.5px] text-ink-soft">
        {t(WHY[d.why])}
        {` · ${t('leg.straight', { km: formatNumber(d.km, lang, d.km < 10 ? 1 : 0) })}`}
        {other ? ` · ${other}` : ''}
        {d.transitStatus === 'error' && ` · ${t('leg.transitError')}`}
      </div>
      {late > 0 && <div className="mt-0.5 text-[10.5px] font-bold text-warning">{t('leg.tight', { gap: Math.max(0, gapMin!), n: late })}</div>}
      {d.pick === 'transit' && tr && (
        <ol className="mt-1.5 space-y-1">
          {tr.steps.map((s, i) => {
            const last = i === tr.steps.length - 1
            if (s.kind === 'walk')
              return (
                <li key={i} className="flex items-start gap-1.5">
                  <Footprints className="mt-0.5 size-3 shrink-0 text-sage-500" aria-hidden />
                  <span>
                    {i === 0
                      ? t('leg.step.walkToStop', { dist: dist(s.meters), min: s.min, stop: (tr.steps[1] as RideStep | undefined)?.from ?? '' })
                      : last
                        ? t('leg.step.walkToPlace', { dist: dist(s.meters), min: s.min, place: toLabel ?? leg.toName })
                        : s.meters < 30
                          ? t('leg.step.changeInStation', { min: s.min })
                          : t('leg.step.walkChange', { dist: dist(s.meters), min: s.min })}
                  </span>
                </li>
              )
            return (
              <li key={i} className="flex items-start gap-1.5">
                <RideIcon mode={s.mode} className="mt-0.5 size-3 shrink-0 text-sage-500" />
                <span>
                  {s.code && (
                    <span
                      className="mr-1 inline-block rounded px-1 text-[10px] font-bold"
                      style={s.color ? { background: s.color, color: textOn(s.color) } : undefined}
                    >
                      {s.code}
                    </span>
                  )}
                  <span className="font-bold">{t(RIDE_LABEL[s.mode])}</span> {s.line}
                  {s.headsign ? t('leg.step.towards', { dir: s.headsign }) : ''}
                  {t('leg.step.ride', { from: s.from, to: s.to, n: s.stops, min: s.min })}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

/** Black or white text on a line colour. */
function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)
  return l > 150 ? '#1f2a24' : '#ffffff'
}
