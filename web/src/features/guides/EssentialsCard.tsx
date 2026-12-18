import { Car, Clock, Coins, Languages, Phone, PhoneCall, Plug } from 'lucide-react'
import type { ReactNode } from 'react'
import { Card, CardTitle } from '../../components/ui/Card'
import { useI18n } from '../../i18n/I18nProvider'
import { currencyName, formatDate, formatNumber, languageName } from '../../lib/format'
import type { Country } from '../explore/types'
import { providerName, rateParts, useEssentials, useHomeCurrency, useRate, zoneOffsetMin } from './queries'
import type { Named } from './queries'

const pick = (n: Named, lang: 'zh' | 'en') => (lang === 'zh' ? (n.zh ?? n.en) : (n.en ?? n.zh)) ?? ''

function Row({ icon, label, children, hint }: { icon: ReactNode; label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-xl bg-sage-50 px-3.5 py-3">
      <span className="mt-0.5 text-sage-500 [&>svg]:size-4" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-[11px] font-bold text-ink-soft">{label}</div>
        <div className="mt-0.5 text-[15px] font-bold text-ink">{children}</div>
        {hint && <div className="mt-0.5 text-[11px] text-ink-soft">{hint}</div>}
      </div>
    </div>
  )
}

/** "比你晚 8 小时" — the destination's clock against the reader's. */
export function useLocalClock(timeZone: string | null | undefined) {
  const { t, lang } = useI18n()
  if (!timeZone) return null
  const now = new Date()
  const there = zoneOffsetMin(timeZone, now)
  if (there === null) return null
  const here = -now.getTimezoneOffset()
  const diffH = (there - here) / 60
  const time = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-GB', { timeZone, hour: '2-digit', minute: '2-digit', weekday: 'short' }).format(now)
  const n = formatNumber(Math.abs(diffH), lang, 1)
  const diff = diffH === 0 ? t('guide.timeSame') : diffH > 0 ? t('guide.timeAhead', { n }) : t('guide.timeBehind', { n })
  return { time, diff, zone: timeZone }
}

/** The practical facts: emergency numbers, money, plugs, driving, language, local time. */
export function EssentialsCard({ country, timeZone, compact = false }: { country: Country; timeZone?: string | null; compact?: boolean }) {
  const { t, lang } = useI18n()
  const q = useEssentials(country.code)
  const home = useHomeCurrency()
  const cur = country.currencies[0]
  const rate = useRate(cur?.code, home)
  const parts = rateParts(rate.data?.rate.rate)
  const clock = useLocalClock(timeZone)
  const e = q.data
  const na = <span className="font-medium text-muted">{q.isPending ? t('guide.loading') : t('guide.notRecorded')}</span>

  const emergency = e?.emergency.length
    ? e.emergency.map((x) => (
        <span key={x.number} className="mr-3 inline-block">
          <span className="text-lg text-forest-700">{x.number}</span>
          {x.uses.length > 0 && <span className="ml-1 text-[11px] font-medium text-ink-soft">{x.uses.map((u) => pick(u, lang)).join(' / ')}</span>}
          {x.addedFrom && <span className="ml-1 text-[10px] opacity-75">{t('guide.addedFrom', { source: x.addedFrom.name })}</span>}
        </span>
      ))
    : na

  return (
    <Card className="p-5">
      <CardTitle icon={<PhoneCall />}>{t('guide.essentials')}</CardTitle>
      <div className={compact ? 'grid gap-2.5 sm:grid-cols-2' : 'grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3'}>
        <Row icon={<Phone />} label={t('guide.emergency')} hint={e?.emergency.length ? t('guide.emergencyHint') : undefined}>
          {emergency}
        </Row>
        <Row
          icon={<Coins />}
          label={t('guide.currency')}
          hint={
            cur && cur.code !== home
              ? rate.data && parts
                ? t('guide.rate', { from: `${formatNumber(parts.amount, lang)} ${cur.code}`, value: formatNumber(parts.value, lang, 2), to: home, date: formatDate(rate.data.rate.date, lang, { month: 'short', day: 'numeric' }), provider: providerName(rate.data.rate.provider) })
                : rate.isError || (rate.data && !parts)
                  ? t('guide.rateUnavailable')
                  : t('guide.loading')
              : undefined
          }
        >
          {cur ? `${currencyName(cur.code, cur.name, lang)} (${cur.code}${cur.symbol ? ` ${cur.symbol}` : ''})` : t('guide.notRecorded')}
        </Row>
        <Row icon={<Plug />} label={t('guide.plugs')} hint={e?.voltage.length ? e.voltage.map((v) => `${v.volts} V${v.hertz ? ` · ${v.hertz} Hz` : ''}`).join(lang === 'zh' ? '，' : ', ') : undefined}>
          {e?.plugs.length ? e.plugs.map((p) => (p.type ? `Type ${p.type}` : pick(p, lang))).join(' / ') : na}
        </Row>
        <Row icon={<Car />} label={t('guide.driving')}>
          {e?.drivingSide ? t(e.drivingSide === 'left' ? 'guide.driveLeft' : 'guide.driveRight') : na}
        </Row>
        <Row icon={<Languages />} label={t('guide.languages')} hint={e?.callingCode ? t('guide.callingCode', { code: e.callingCode }) : undefined}>
          {country.languages.length ? country.languages.map((l) => languageName(l.code, l.name, lang)).join(lang === 'zh' ? '、' : ', ') : t('guide.notRecorded')}
        </Row>
        <Row icon={<Clock />} label={t('guide.localTime')} hint={clock ? `${clock.diff} · ${clock.zone}` : undefined}>
          {clock ? clock.time : <span className="font-medium text-muted">{timeZone === undefined ? t('guide.loading') : t('guide.notRecorded')}</span>}
        </Row>
      </div>
      <p className="mt-3 text-[11px] text-muted">
        {t('guide.essentialsSource')}{' '}
        {e && (
          <a href={e.source.url} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">
            Wikidata
          </a>
        )}
        {' · world-countries · Frankfurter · Open-Meteo'}
      </p>
    </Card>
  )
}
