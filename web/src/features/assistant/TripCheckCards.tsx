import type { ReactNode } from 'react'
import { AlertTriangle, CalendarClock, Car, CheckCircle2, CircleSlash, ClipboardList, ExternalLink, Home, Moon, Plane, Sparkles, Sun, Thermometer, Utensils } from 'lucide-react'
import { useI18n } from '../../i18n/I18nProvider'
import { formatDate } from '../../lib/format'
import type { CheckCard as Check, PlacesCard as Places, TimeNote } from './types'

const regionNames: Record<string, Intl.DisplayNames | undefined> = {}
function countryName(code: string, lang: 'zh' | 'en') {
  try {
    regionNames[lang] ??= new Intl.DisplayNames([lang === 'zh' ? 'zh-Hans' : 'en'], { type: 'region' })
    return regionNames[lang]!.of(code) ?? code
  } catch {
    return code
  }
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="mt-3 first:mt-0">
      <h4 className="flex items-center gap-1.5 text-xs font-bold text-ink">
        <span className="text-sage-500 [&>svg]:size-3.5">{icon}</span>
        {title}
      </h4>
      <div className="mt-1 text-xs text-ink-soft">{children}</div>
    </section>
  )
}

function TimeLine({ n }: { n: TimeNote }) {
  const { t, lang } = useI18n()
  const d = (iso: string) => formatDate(iso, lang, { month: 'short', day: 'numeric' })
  const sep = lang === 'zh' ? '、' : ', '
  switch (n.kind) {
    case 'date_past':
      return <>{t('check.datePast', { said: formatDate(n.said, lang, { year: 'numeric', month: 'short', day: 'numeric' }), year: n.assumed.slice(0, 4) })}</>
    case 'long_haul':
      return <>{t('check.longHaul', { from: n.from, to: n.to, km: n.km.toLocaleString(), h: n.hours })}</>
    case 'holiday':
      return <>{t('check.holiday', { country: countryName(n.country, lang), days: n.dates.map((x, i) => `${d(x)}${lang === 'en' ? ` (${n.names[i]})` : ''}`).join(sep) })}</>
    case 'transfer_holiday':
      return <>{t('check.transferHoliday', { date: d(n.date) })}</>
    case 'polar_night':
      return <>{t('check.polarNight', { city: n.city, from: d(n.from), to: d(n.to) })}</>
    case 'short_daylight':
      return <>{t('check.shortDay', { city: n.city, h: n.hours })}</>
    case 'midnight_sun':
      return <>{t('check.midnightSun', { city: n.city })}</>
    case 'aurora':
      return <>{t(`check.aurora.${n.chance}`, { city: n.city, lat: Math.round(n.magLat) })}</>
    case 'aurora_too_bright':
      return <>{t('check.auroraBright', { city: n.city })}</>
    case 'event_misplaced':
      return <>{t('check.misplaced', { need: n.need, date: d(n.date), base: n.base })}</>
    case 'days_short':
      return <>{t('check.daysShort', { want: n.want, have: n.have, from: d(n.from), to: d(n.to) })}</>
    case 'travel_days':
      return <>{[n.out ? t('check.flightOut', { date: d(n.out) }) : '', n.home ? t('check.flightHome', { date: d(n.home) }) : ''].filter(Boolean).join(' ')}</>
    case 'climate':
      return <>{t('check.climate', { city: n.city, month: n.month, max: Math.round(n.maxC), min: Math.round(n.minC), wet: Math.round(n.wetDayShare * 100) })}</>
  }
}

const TIME_ICON: Record<TimeNote['kind'], ReactNode> = {
  date_past: <AlertTriangle />,
  long_haul: <Plane />,
  holiday: <CalendarClock />,
  transfer_holiday: <AlertTriangle />,
  polar_night: <Moon />,
  short_daylight: <Sun />,
  midnight_sun: <Sun />,
  aurora: <Sparkles />,
  aurora_too_bright: <CircleSlash />,
  event_misplaced: <AlertTriangle />,
  climate: <Thermometer />,
  days_short: <AlertTriangle />,
  travel_days: <Plane />,
}

/**
 * The trip check above a plan: assumptions, which wish is done where, what cannot be done, the moves
 * between bases, time checks the app computed, the aurora rule, cheap local dishes and season notes.
 */
export function CheckCard({ card }: { card: Check }) {
  const { t, lang } = useI18n()
  const d = (iso: string) => formatDate(iso, lang, { month: 'short', day: 'numeric' })
  const sep = lang === 'zh' ? '、' : ', '
  const colon = lang === 'zh' ? '：' : ': '
  return (
    <div className="mt-3 rounded-xl border border-line bg-sage-100/40 p-3">
      {card.assumptions.length > 0 && (
        <Section icon={<ClipboardList />} title={t('check.assumptions')}>
          <ul className="list-disc space-y-0.5 pl-4">
            {card.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Section>
      )}
      {card.bases.length > 0 && (
        <Section icon={<Home />} title={t('check.bases', { n: card.bases.length })}>
          <ol className="space-y-1">
            {card.bases.map((b) => (
              <li key={b.name}>
                <span className="font-bold text-ink">
                  {b.name}
                  {b.country && ` · ${countryName(b.country, lang)}`}
                </span>
                {b.dates && ` · ${d(b.dates.start)}–${d(b.dates.end)}`}
                {b.nights > 0 && ` · ${t('check.nights', { n: b.nights })}`}
                {b.covers.length > 0 && (
                  <span className="ml-1 inline-flex items-center gap-0.5 text-forest-700">
                    <CheckCircle2 className="size-3" aria-hidden /> {b.covers.join(sep)}
                  </span>
                )}
                {b.why && <div className="text-xs text-muted">{b.why}</div>}
              </li>
            ))}
          </ol>
        </Section>
      )}
      {card.unmet.length > 0 && (
        <Section icon={<CircleSlash />} title={t('check.unmet')}>
          <ul className="space-y-0.5">
            {card.unmet.map((u) => (
              <li key={u.need}>
                <span className="font-bold text-ink">{u.need}</span>
                {colon}{u.why || t('check.unmetNoBase')}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {card.route.length > 0 && (
        <Section icon={<Car />} title={t('check.route')}>
          <ul className="space-y-0.5">
            {card.route.map((r) => (
              <li key={r.date}>
                {d(r.date)} · {r.from} → {r.to} ·{' '}
                {r.long
                  ? t(r.rail === true ? 'check.routeLongRail' : r.rail === false ? 'check.routeLongNoRail' : 'check.routeLong', { km: r.km, h: Math.round(r.minutes / 6) / 10 })
                  : r.mode === 'flight'
                    ? t(r.rail ? 'check.routeFlightRail' : 'check.routeFlight', { km: r.km })
                    : r.mode === 'train'
                      ? t('check.routeTrain')
                      : t('check.routeDrive', { km: r.km, h: Math.round(r.minutes / 6) / 10 })}
                {r.holiday && <span className="text-warning"> · {t('check.routeHoliday')}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-0.5 text-xs text-muted">{t('check.routeNote')}</p>
        </Section>
      )}
      {card.time.length > 0 && (
        <Section icon={<CalendarClock />} title={t('check.time')}>
          <ul className="space-y-1">
            {card.time.map((n, i) => (
              <li key={i} className="flex gap-1.5">
                <span className="mt-0.5 shrink-0 text-sage-500 [&>svg]:size-3">{TIME_ICON[n.kind]}</span>
                <span>
                  <TimeLine n={n} />
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {card.flex && (
        <Section icon={<Sparkles />} title={t('check.flexTitle', { need: card.flex.need })}>
          {t('check.flex', { base: card.flex.base, n: card.flex.nights })}
        </Section>
      )}
      {card.season.length > 0 && (
        <Section icon={<CalendarClock />} title={t('check.season')}>
          <ul className="space-y-0.5">
            {card.season.map((s) => (
              <li key={s.need}>
                <span className="font-bold text-ink">{s.need}</span>{colon}{s.note}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {card.food.length > 0 && (
        <Section icon={<Utensils />} title={t('check.food')}>
          <ul className="space-y-0.5">
            {card.food.map((f) => (
              <li key={f.city}>
                <span className="font-bold text-ink">{f.city}</span>{colon}{f.dishes.join(sep)}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <p className="mt-3 text-xs leading-relaxed text-muted">
        {t('check.source')}
        {inXmasSeason(card) && ` ${t('check.peakXmas')}`}
      </p>
    </div>
  )
}

/** The trip touches 20 Dec – 6 Jan (Christmas and New Year high season). Without dates, no claim. */
function inXmasSeason(card: Check): boolean {
  const ds = card.bases.flatMap((b) => (b.dates ? [b.dates.start, b.dates.end] : [])).sort()
  if (!ds.length) return false
  const from = ds[0]!
  const to = ds[ds.length - 1]!
  for (let y = Number(from.slice(0, 4)) - 1; y <= Number(to.slice(0, 4)); y++) {
    if (from <= `${y + 1}-01-06` && to >= `${y}-12-20`) return true
  }
  return false
}

/** Real places per city on the first turn, with why / when, the months' past weather and rough season events. */
export function PlacesCard({ card }: { card: Places }) {
  const { t, lang } = useI18n()
  return (
    <div className="mt-3 space-y-3">
      {card.cities.map((c) => (
        <div key={c.name} className="rounded-xl border border-line bg-surface p-3">
          <div className="text-sm font-bold text-ink">{c.name}</div>
          {c.climate.length > 0 && (
            <div className="mt-0.5 space-y-0.5 text-xs text-ink-soft">
              {c.climate.map((x) => (
                <div key={x.month} className="flex items-center gap-1">
                  <Thermometer className="size-3" aria-hidden />
                  {t('places.climate', { month: x.month, max: Math.round(x.maxC), min: Math.round(x.minC), wet: Math.round(x.wetDayShare * 100), years: x.years.join('/') })}
                </div>
              ))}
            </div>
          )}
          <ol className="mt-2 space-y-1.5">
            {c.picks.map((p, i) => (
              <li key={`${p.id}-${i}`} className="text-xs">
                <span className="font-bold text-ink">{p.name}</span>
                {p.when && <span className="ml-1 text-forest-700">· {p.when}</span>}
                {p.indoor && <span className="ml-1 rounded bg-sky-100 px-1 text-xs text-sky-800">{t('places.indoor')}</span>}
                {p.wikidataId && (
                  <a href={`https://www.wikidata.org/wiki/${p.wikidataId}`} target="_blank" rel="noreferrer" className="ml-1 inline-flex align-middle text-muted hover:text-ink" aria-label={t('places.source')}>
                    <ExternalLink className="size-3" />
                  </a>
                )}
                {p.why && <div className="text-ink-soft">{p.why}</div>}
                {p.near && p.near.length > 0 && <div className="text-xs text-muted">{t('places.near', { names: p.near.join(lang === 'zh' ? '、' : ', ') })}</div>}
              </li>
            ))}
          </ol>
          {c.events.length > 0 && (
            <div className="mt-2 border-t border-line pt-2 text-xs text-ink-soft">
              <span className="font-bold">{t('places.events')}</span>{' '}
              {c.events.map((e) => `${e.name}${e.when ? (lang === 'zh' ? `（${e.when}）` : ` (${e.when})`) : ''}`).join(lang === 'zh' ? '；' : '; ')}
            </div>
          )}
        </div>
      ))}
      <p className="text-xs leading-relaxed text-muted">{t('places.sourceNote')}</p>
    </div>
  )
}
