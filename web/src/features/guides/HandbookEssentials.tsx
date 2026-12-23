import { Car, Clock, Coins, Languages, Phone, Plug } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n } from '../../i18n/I18nProvider'
import { currencyName, formatDate, formatNumber, languageName } from '../../lib/format'
import { useCountry } from '../explore/queries'
import type { TripDetail } from '../trips/types'
import { ClimateChart, monthShort } from './ClimateCard'
import { useLocalClock } from './EssentialsCard'
import { providerName, rateParts, useClimate, useTimeZone, useEssentials, useRate } from './queries'
import type { Named } from './queries'
import { useTipText } from './TipsCard'
import { guideTips, tripMonths } from './tips'
import { tripCities } from '../trips/tripCities'
import { tripCountries } from '../trips/countries'

const pick = (n: Named, lang: 'zh' | 'en') => (lang === 'zh' ? (n.zh ?? n.en) : (n.en ?? n.zh)) ?? ''

function Fact({ icon, label, children, hint }: { icon: ReactNode; label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="handbook-avoid rounded-xl border border-line px-4 py-3">
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-ink-soft">
        <span className="text-sage-500 [&>svg]:size-3.5">{icon}</span> {label}
      </div>
      <div className="mt-1 text-[15px] font-bold text-ink">{children}</div>
      {hint && <div className="mt-0.5 text-[11px] text-ink-soft">{hint}</div>}
    </div>
  )
}

/**
 * The handbook's "before you go" page: emergency numbers, money, plugs, driving, local time,
 * the measured climate of the trip's months and the tips that follow from them.
 * Returns null when the trip has no country (nothing reliable to say).
 */
export function HandbookEssentials({ trip, code = trip.countryCode, kicker, title }: { trip: TripDetail; code?: string | null; kicker: ReactNode; title: ReactNode }) {
  const { t, lang } = useI18n()
  const country = useCountry(code ?? '', !!code)
  // The trip's own place is in its main country; another country of the trip uses its capital.
  const own = code === trip.countryCode ? trip.latlng : null
  const latlng = own ?? country.data?.media?.capital?.latlng ?? null
  const climate = useClimate(latlng)
  const ess = useEssentials(code)
  const cur = country.data?.country.currencies[0]
  const rate = useRate(cur?.code, trip.currency)
  const parts = rateParts(rate.data?.rate.rate)
  const zone = useTimeZone(latlng)
  const clock = useLocalClock(zone.data ?? climate.data?.timezone)
  const tipText = useTipText()
  if (!code || !country.data) return null

  const months = tripMonths(trip.startDate, trip.endDate)
  const inTrip = (climate.data?.months ?? []).filter((m) => months.includes(m.month))
  const tips = guideTips(inTrip, ess.data)
  const e = ess.data
  // Still loading (or the source could not be reached) is not the same as "not recorded".
  const missingText = ess.isPending ? t('guide.loading') : ess.isError ? t('guide.unreachable') : t('guide.notRecorded')
  const none = <span className="font-medium text-muted">{missingText}</span>

  return (
    <>
      {kicker}
      {title}
      <div className="mt-6 rounded-2xl bg-forest-700 px-5 py-4 text-white">
        <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase opacity-85">
          <Phone className="size-3.5" aria-hidden /> {t('guide.emergency')}
        </div>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-6 gap-y-1">
          {e?.emergency.length ? (
            e.emergency.map((x) => (
              <span key={x.number}>
                <span className="font-display text-3xl font-bold">{x.number}</span>
                {x.uses.length > 0 && <span className="ml-1.5 text-xs opacity-85">{x.uses.map((u) => pick(u, lang)).join(' / ')}</span>}
          {x.addedFrom && <span className="ml-1 text-[10px] opacity-75">{t('guide.addedFrom', { source: x.addedFrom.name })}</span>}
              </span>
            ))
          ) : (
            <span className="text-sm opacity-85">{missingText}</span>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Fact
          icon={<Coins />}
          label={t('guide.currency')}
          hint={
            cur && cur.code !== trip.currency
              ? rate.data && parts
                ? t('guide.rate', { from: `${formatNumber(parts.amount, lang)} ${cur.code}`, value: formatNumber(parts.value, lang, 2), to: trip.currency, date: formatDate(rate.data.rate.date, lang), provider: providerName(rate.data.rate.provider) })
                : rate.isPending
                  ? t('guide.loading')
                  : t('guide.rateUnavailable')
              : undefined
          }
        >
          {cur ? `${currencyName(cur.code, cur.name, lang)} (${cur.code})` : none}
        </Fact>
        <Fact icon={<Clock />} label={t('guide.localTime')} hint={clock?.zone}>
          {clock ? clock.diff : none}
        </Fact>
        <Fact icon={<Plug />} label={t('guide.plugs')} hint={e?.voltage.length ? e.voltage.map((v) => `${v.volts} V${v.hertz ? ` · ${v.hertz} Hz` : ''}`).join(lang === 'zh' ? '，' : ', ') : undefined}>
          {e?.plugs.length ? e.plugs.map((p) => (p.type ? `Type ${p.type}` : pick(p, lang))).join(' / ') : none}
        </Fact>
        <Fact icon={<Car />} label={t('guide.driving')}>
          {e?.drivingSide ? t(e.drivingSide === 'left' ? 'guide.driveLeft' : 'guide.driveRight') : none}
        </Fact>
        <Fact icon={<Languages />} label={t('guide.languages')} hint={e?.callingCode ? t('guide.callingCode', { code: e.callingCode }) : undefined}>
          {country.data.country.languages.map((l) => languageName(l.code, l.name, lang)).join(lang === 'zh' ? '、' : ', ') || none}
        </Fact>
      </div>

      {climate.data && (
        <div className="handbook-avoid mt-8">
          <h3 className="text-base font-bold text-ink">{t('handbook.climateTitle', { place: own ? (trip.destinationName.split(' · ')[0] ?? '') : (lang === 'zh' ? (country.data.media?.capital?.nameZh ?? '') : (country.data.media?.capital?.nameEn ?? '')), months: months.map((m) => monthShort(m, lang)).join(lang === 'zh' ? '、' : ', ') })}</h3>
          <ul className="mt-2 space-y-1 text-sm text-ink">
            {inTrip.map((m) => (
              <li key={m.month}>
                {t('guide.monthDetail', { month: monthShort(m.month, lang), hi: m.maxC, lo: m.minC, rain: m.wetDays, mm: m.precipMm, light: m.daylightH ?? '—' })}
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <ClimateChart months={climate.data.months} selected={months} height={130} detail={false} />
          </div>
        </div>
      )}

      {code === trip.countryCode && tripCountries(trip).length <= 1 && <OtherCities trip={trip} months={months} />}

      {tips.length > 0 && (
        <div className="handbook-avoid mt-6">
          <h3 className="text-base font-bold text-ink">{t('handbook.tipsTitle')}</h3>
          <ul className="mt-2 space-y-1.5">
            {tips.map((tip) => (
              <li key={tip.kind} className="flex gap-2 text-sm text-ink">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-sage-500" aria-hidden />
                <span>{tipText(tip).text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-6 text-[10px] text-muted">
        {t('handbook.essentialsSource', { from: climate.data?.years[0] ?? '—', to: climate.data?.years.at(-1) ?? '—' })}
      </p>
    </>
  )
}

/**
 * The trip's other cities (multi-city trips): each one's measured weather in the travel months and
 * the packing tips that follow — Da Nang's rainy December is not Hanoi's.
 */
export function OtherCities({ trip, months }: { trip: TripDetail; months: number[] }) {
  const { t } = useI18n()
  const cities = tripCities(trip).slice(1)
  if (cities.length === 0) return null
  return (
    <div className="handbook-avoid mt-6">
      <h3 className="text-base font-bold text-ink">{t('handbook.cityClimate')}</h3>
      <ul className="mt-2 space-y-2">
        {cities.map((c) => (
          <CityClimate key={c.key} name={c.name} latlng={c.latlng} months={months} />
        ))}
      </ul>
    </div>
  )
}

function CityClimate({ name, latlng, months }: { name: string; latlng: [number, number]; months: number[] }) {
  const { t, lang } = useI18n()
  const climate = useClimate(latlng)
  const tipText = useTipText()
  const inTrip = (climate.data?.months ?? []).filter((m) => months.includes(m.month))
  const detail = climate.isPending
    ? t('guide.loading')
    : inTrip.length
      ? inTrip.map((m) => t('guide.monthDetail', { month: monthShort(m.month, lang), hi: m.maxC, lo: m.minC, rain: m.wetDays, mm: m.precipMm, light: m.daylightH ?? '—' })).join(lang === 'zh' ? '；' : '; ')
      : t('guide.notRecorded')
  const tips = guideTips(inTrip, null)
  return (
    <li className="text-sm text-ink">
      <div>{t('handbook.cityClimateRow', { place: name, detail })}</div>
      {tips.length > 0 && <div className="mt-0.5 text-[12px] text-ink-soft">{tips.map((tip) => tipText(tip).text).join(' ')}</div>}
    </li>
  )
}
