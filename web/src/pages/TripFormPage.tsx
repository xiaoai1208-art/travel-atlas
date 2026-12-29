import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Briefcase, Save, X } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Button, ButtonLink } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Flag } from '../components/ui/Flag'
import { SelectField, TextAreaField, TextField } from '../components/ui/Field'
import { PageHeader } from '../components/ui/PageHeader'
import { ErrorState, LoadingState } from '../components/ui/States'
import { useCountries, useCountryMedia } from '../features/explore/queries'
import { usePlaceSearch } from '../features/places/queries'
import { useCreateTrip, useTrip, useUpdateTrip } from '../features/trips/queries'
import { cn } from '../lib/cn'
import { focusFirstError } from '../lib/focusError'
import { celebrateFirstTrip } from '../lib/celebrate'
import type { TripDetail, TripInput } from '../features/trips/types'
import { useI18n } from '../i18n/I18nProvider'
import type { MessageKey } from '../i18n/zh'
import { currencyName, tripLength } from '../lib/format'

type Draft = {
  name: string
  countryCode: string
  /** Further countries of a trip across borders, in visiting order. */
  otherCountries: string[]
  cityName: string
  destinationName: string
  destinationTouched: boolean
  startDate: string
  endDate: string
  travellers: string
  budget: string
  currency: string
  notes: string
  status: 'planning' | 'ongoing' | 'completed'
}

type Errors = Partial<Record<keyof Draft, MessageKey>>

function validate(d: Draft): Errors {
  const e: Errors = {}
  if (!d.name.trim()) e.name = 'form.required'
  if (!d.countryCode && !d.otherCountries.length && !d.cityName.trim()) e.countryCode = 'trip.form.destinationRequired'
  if (!d.startDate) e.startDate = 'form.required'
  if (!d.endDate) e.endDate = 'form.required'
  if (d.startDate && d.endDate && d.endDate < d.startDate) e.endDate = 'trip.form.endBeforeStart'
  if (d.startDate && d.endDate && d.endDate >= d.startDate && tripLength(d.startDate, d.endDate) > 90) e.endDate = 'trip.form.tooLong'
  const n = Number(d.travellers)
  if (!Number.isInteger(n) || n < 1 || n > 100) e.travellers = 'trip.form.travellersRange'
  if (d.budget.trim() && (!Number.isFinite(Number(d.budget)) || Number(d.budget) < 0)) e.budget = 'form.nonNegative'
  return e
}

function TripForm({ initial }: { initial?: TripDetail }) {
  const { t, lang } = useI18n()
  const navigate = useNavigate()
  const countries = useCountries()
  const media = useCountryMedia()
  const create = useCreateTrip()
  const update = useUpdateTrip(initial?.id ?? '')
  const [submitted, setSubmitted] = useState(false)
  // Shortening a trip with plans on the removed days: asked once, right above the save button.
  const [askedShorten, setAskedShorten] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft>(() => ({
    name: initial?.name ?? '',
    countryCode: initial?.countryCode ?? '',
    otherCountries: (initial?.countryCodes ?? []).filter((c) => c !== initial?.countryCode),
    cityName: initial?.cityName ?? '',
    destinationName: initial?.destinationName ?? '',
    destinationTouched: !!initial,
    startDate: initial?.startDate ?? '',
    endDate: initial?.endDate ?? '',
    travellers: String(initial?.travellers ?? 2),
    budget: initial?.budget !== null && initial?.budget !== undefined ? String(initial.budget) : '',
    currency: initial?.currency ?? 'MYR',
    notes: initial?.notes ?? '',
    status: initial?.status ?? 'planning',
  }))

  const list = countries.data?.countries ?? []
  const sorted = useMemo(
    () => [...list].sort((a, b) => (lang === 'zh' ? a.name.zh.localeCompare(b.name.zh, 'zh-Hans-CN') : a.name.en.localeCompare(b.name.en))),
    [list, lang],
  )
  const currencies = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of list) for (const cur of c.currencies) if (!m.has(cur.code)) m.set(cur.code, currencyName(cur.code, cur.name, lang))
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [list, lang])

  // Days that a shorter trip would drop, and how many plans are on them.
  const newDays = draft.startDate && draft.endDate && draft.endDate >= draft.startDate ? tripLength(draft.startDate, draft.endDate) : null
  const dropped = initial && newDays !== null && newDays >= 1 ? initial.days.slice(newDays) : []
  const droppedCount = dropped.reduce((s, d) => s + d.activities.length, 0)
  const shorten = droppedCount > 0 && newDays !== null ? { from: newDays + 1, to: initial!.days.length, count: droppedCount } : null
  const shortenKey = shorten ? `${draft.startDate}|${draft.endDate}` : null

  const country = list.find((c) => c.code === draft.countryCode)
  const autoDestination = [country ? (lang === 'zh' ? country.name.zh : country.name.en) : '', draft.cityName.trim()].filter(Boolean).join(lang === 'zh' ? '' : ', ')
  const destination = draft.destinationTouched ? draft.destinationName : autoDestination
  // A destination typed in another country than the one chosen (France, "Tokyo"): said, with a one-tap fix.
  const [checkName, setCheckName] = useState('')
  const [ackElsewhere, setAckElsewhere] = useState('')
  const [waitCheck, setWaitCheck] = useState(false)
  const found = usePlaceSearch(checkName, lang)
  const chosen = [draft.countryCode, ...draft.otherCountries].filter(Boolean)
  const elsewhere = (() => {
    const top = found.data?.[0]
    if (!checkName || !top?.countryCode || !chosen.length) return null
    const cc = top.countryCode.toUpperCase()
    if (chosen.includes(cc)) return null
    const c = list.find((x) => x.code === cc)
    return { code: cc, name: c ? (lang === 'zh' ? c.name.zh : c.name.en) : cc, place: top.name }
  })()
  const errors = validate(draft)
  const show = (k: keyof Draft) => (submitted && errors[k] ? t(errors[k]!) : undefined)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (Object.keys(errors).length) {
      focusFirstError(e.currentTarget as HTMLElement)
      return
    }
    if (shorten && askedShorten !== shortenKey) {
      setAskedShorten(shortenKey)
      return
    }
    // A city in another country than the one chosen (France, 东京): saved only after a second click.
    const cityNow = draft.cityName.trim()
    const cityChanged = cityNow !== (initial?.cityName ?? '').trim() || draft.countryCode !== (initial?.countryCode ?? '')
    if (cityChanged && cityNow.length >= 2 && (checkName !== cityNow || found.isFetching)) {
      setCheckName(cityNow)
      setWaitCheck(true)
      return
    }
    setWaitCheck(false)
    if (elsewhere && ackElsewhere !== `${elsewhere.code}|${checkName}`) {
      setAckElsewhere(`${elsewhere.code}|${checkName}`)
      return
    }
    // Use the capital's coordinates only when it is clearly the destination; otherwise leave unknown.
    const capital = draft.countryCode ? media.data?.media[draft.countryCode]?.capital : undefined
    const city = draft.cityName.trim()
    const isCapital = !city || (capital && [capital.nameZh, capital.nameEn, country?.capital[0]].some((n) => n && n.toLowerCase() === city.toLowerCase()))
    const input: TripInput = {
      name: draft.name.trim(),
      destinationName: destination.trim() || autoDestination,
      countryCode: draft.countryCode || draft.otherCountries[0] || null,
      countryCodes: [...new Set([draft.countryCode, ...draft.otherCountries].filter(Boolean))],
      cityName: city || null,
      latlng: isCapital && capital ? capital.latlng : (initial?.latlng ?? null),
      startDate: draft.startDate,
      endDate: draft.endDate,
      travellers: Number(draft.travellers),
      budget: draft.budget.trim() ? Number(draft.budget) : null,
      currency: draft.currency,
      notes: draft.notes,
      ...(initial ? { status: draft.status } : {}),
    }
    if (initial) update.mutate(input, { onSuccess: () => navigate(`/trips/${initial.id}`) })
    else
      create.mutate(input, {
        onSuccess: (trip) => {
          celebrateFirstTrip()
          navigate(`/trips/${trip.id}`)
        },
      })
  }

  const busy = create.isPending || update.isPending
  const serverError = create.error ?? update.error

  return (
    <Card className="p-5">
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('trip.form.name')} value={draft.name} onChange={(e) => set('name', e.target.value)} error={show('name')} placeholder={t('trip.form.namePlaceholder')} wrapperClassName="sm:col-span-2" />
        <SelectField label={t('trip.form.country')} value={draft.countryCode} onChange={(e) => set('countryCode', e.target.value)} error={show('countryCode')}>
          <option value="">{t('trip.form.chooseCountry')}</option>
          {sorted.map((c) => (
            <option key={c.code} value={c.code}>
              {lang === 'zh' ? `${c.name.zh} · ${c.name.en}` : c.name.en}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('trip.form.city')}
          value={draft.cityName}
          onChange={(e) => set('cityName', e.target.value)}
          onBlur={(e) => {
            const v = e.target.value.trim()
            if (v.length >= 2) setCheckName(v)
          }}
          placeholder={t('trip.form.cityPlaceholder')}
        />
        {elsewhere && checkName === draft.cityName.trim() && (
          <p role="alert" className="-mt-2 flex flex-wrap items-center gap-2 text-xs font-bold text-warning sm:col-span-2">
            {t('trip.form.otherCountry', { place: elsewhere.place, country: elsewhere.name })}
            <button type="button" className="font-bold text-forest-700 underline" onClick={() => set('otherCountries', [...draft.otherCountries, elsewhere.code])}>
              {t('trip.form.addThatCountry', { country: elsewhere.name })}
            </button>
          </p>
        )}
        <div className="sm:col-span-2">
          <SelectField
            label={t('trip.form.otherCountries')}
            hint={t('trip.form.otherCountriesHint')}
            value=""
            onChange={(e) => {
              const code = e.target.value
              if (code && code !== draft.countryCode && !draft.otherCountries.includes(code)) set('otherCountries', [...draft.otherCountries, code])
            }}
          >
            <option value="">{t('trip.form.addCountry')}</option>
            {sorted
              .filter((c) => c.code !== draft.countryCode && !draft.otherCountries.includes(c.code))
              .map((c) => (
                <option key={c.code} value={c.code}>
                  {lang === 'zh' ? `${c.name.zh} · ${c.name.en}` : c.name.en}
                </option>
              ))}
          </SelectField>
          {draft.otherCountries.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {draft.otherCountries.map((code) => {
                const c = list.find((x) => x.code === code)
                const label = c ? (lang === 'zh' ? c.name.zh : c.name.en) : code
                return (
                  <li key={code} className="inline-flex items-center gap-1.5 rounded-full bg-sage-100 py-1 pr-1 pl-3 text-xs font-bold text-forest-700">
                    <Flag code={code} className="!h-3 !w-4" /> {label}
                    <button
                      type="button"
                      aria-label={t('trip.form.removeCountry', { name: label })}
                      onClick={() => set('otherCountries', draft.otherCountries.filter((x) => x !== code))}
                      className="rounded-full p-0.5 hover:bg-sage-200"
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <TextField
          label={t('trip.form.destinationName')}
          hint={t('trip.form.destinationHint')}
          value={destination}
          onChange={(e) => setDraft((d) => ({ ...d, destinationName: e.target.value, destinationTouched: true }))}
          onBlur={(e) => {
            // Only the place part ("法国东京" → whole text is fine: the lookup takes the best match).
            const v = e.target.value.trim()
            if (draft.destinationTouched && v.length >= 2 && v !== autoDestination) setCheckName(v)
          }}
          wrapperClassName="sm:col-span-2"
        />
        {elsewhere && checkName !== draft.cityName.trim() && (
          <p role="status" className="-mt-2 flex flex-wrap items-center gap-2 text-xs text-warning sm:col-span-2">
            {t('trip.form.otherCountry', { place: elsewhere.place, country: elsewhere.name })}
            <button type="button" className="font-bold text-forest-700 underline" onClick={() => set('otherCountries', [...draft.otherCountries, elsewhere.code])}>
              {t('trip.form.addThatCountry', { country: elsewhere.name })}
            </button>
          </p>
        )}
        <TextField type="date" label={t('trip.form.start')} value={draft.startDate} onChange={(e) => set('startDate', e.target.value)} error={show('startDate')} />
        <TextField type="date" label={t('trip.form.end')} value={draft.endDate} min={draft.startDate || undefined} onChange={(e) => set('endDate', e.target.value)} error={show('endDate')} />
        <TextField type="number" min={1} max={100} label={t('trip.form.travellers')} value={draft.travellers} onChange={(e) => set('travellers', e.target.value)} error={show('travellers')} />
        <div className="grid grid-cols-[1fr_8rem] gap-2">
          <TextField type="number" min={0} step="0.01" label={t('trip.form.budget')} value={draft.budget} onChange={(e) => set('budget', e.target.value)} error={show('budget')} placeholder={t('form.optional')} />
          <SelectField label={t('trip.form.currency')} value={draft.currency} onChange={(e) => set('currency', e.target.value)}>
            {currencies.map(([code, name]) => (
              <option key={code} value={code} title={name}>
                {code}
              </option>
            ))}
          </SelectField>
        </div>
        {/* "Completed" counts the trip in the travel footprint even before its end date. */}
        {initial && (
          <SelectField label={t('trip.form.status')} hint={t('trip.form.statusHint')} value={draft.status} onChange={(e) => set('status', e.target.value as Draft['status'])}>
            {(['planning', 'ongoing', 'completed'] as const).map((st) => (
              <option key={st} value={st}>
                {t(`trip.phase.${st}`)}
              </option>
            ))}
          </SelectField>
        )}
        <TextAreaField label={t('trip.form.notes')} value={draft.notes} onChange={(e) => set('notes', e.target.value)} wrapperClassName="sm:col-span-2" />
        {initial && !shorten && <p className="text-xs text-muted sm:col-span-2">{t('trip.form.dateChangeHint')}</p>}
        {shorten && (
          <p className={cn('rounded-lg px-3 py-2 text-xs sm:col-span-2', askedShorten === shortenKey ? 'bg-amber-50 font-bold text-warning' : 'bg-sage-50 text-ink-soft')} role={askedShorten === shortenKey ? 'alert' : undefined}>
            {t('trip.form.shortenWarn', { days: shorten.from === shorten.to ? String(shorten.from) : `${shorten.from}–${shorten.to}`, n: shorten.count, last: shorten.from - 1 })}
          </p>
        )}
        {serverError && (
          <p className="text-sm text-danger sm:col-span-2" role="alert">
            {serverError.message}
          </p>
        )}
        <div className="flex gap-2 sm:col-span-2">
          {waitCheck && <span className="text-xs text-ink-soft" role="status">{found.isFetching ? t('trip.form.checkingCity') : t('trip.form.checkedCity')}</span>}
          {elsewhere && ackElsewhere === `${elsewhere.code}|${checkName}` && <span className="text-xs font-bold text-warning" role="alert">{t('trip.form.saveAnyway')}</span>}
          <Button type="submit" loading={busy} icon={<Save className="size-4" />}>
            {initial ? (shorten && askedShorten === shortenKey ? t('trip.form.shortenConfirm') : t('action.save')) : t('trip.form.create')}
          </Button>
          <ButtonLink to={initial ? `/trips/${initial.id}` : '/trips'} variant="secondary">
            {t('action.cancel')}
          </ButtonLink>
        </div>
      </form>
    </Card>
  )
}

export function TripNewPage() {
  const t = useT2()
  return (
    <Container>
      <PageHeader eyebrow={t('nav.trips')} eyebrowIcon={<Briefcase />} title={t('trip.new')} description={t('trip.form.intro')} />
      <TripForm />
    </Container>
  )
}

export function TripEditPage() {
  const t = useT2()
  const { id = '' } = useParams()
  const trip = useTrip(id)
  return (
    <Container>
      <PageHeader eyebrow={t('nav.trips')} eyebrowIcon={<Briefcase />} title={t('trip.edit')} />
      {trip.isPending ? <LoadingState /> : trip.isError ? <ErrorState message={trip.error.message} onRetry={() => trip.refetch()} /> : <TripForm initial={trip.data} />}
    </Container>
  )
}

function useT2() {
  return useI18n().t
}
