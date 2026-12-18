import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { SelectField, TextField } from '../../components/ui/Field'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { currencyName } from '../../lib/format'
import { useCountries } from '../explore/queries'
import { categoryLabel, paceHint, paceLabel } from './labels'
import { CATEGORIES } from './types'
import type { Category, Pace } from './types'

export function PreferencePicker({ value, onChange }: { value: Category[]; onChange: (v: Category[]) => void }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('planner.form.preferences')}>
      {CATEGORIES.map((c) => {
        const on = value.includes(c)
        return (
          <button
            key={c}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== c) : [...value, c])}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors',
              on ? 'border-sage-500 bg-sage-500 text-white' : 'border-line bg-surface text-ink-soft hover:border-sage-300 hover:text-ink',
            )}
          >
            {on && <Check className="size-3" aria-hidden />}
            {t(categoryLabel[c])}
          </button>
        )
      })}
    </div>
  )
}

export function PacePicker({ value, onChange }: { value: Pace; onChange: (v: Pace) => void }) {
  const { t } = useI18n()
  return (
    <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t('planner.form.pace')}>
      {(['relaxed', 'moderate', 'intensive'] as const).map((p) => (
        <button
          key={p}
          type="button"
          role="radio"
          aria-checked={value === p}
          aria-label={`${t(paceLabel[p])} — ${t(paceHint[p])}`}
          onClick={() => onChange(p)}
          className={cn(
            'rounded-xl border px-3 py-2 text-left transition-colors',
            value === p ? 'border-sage-500 bg-sage-100/70' : 'border-line bg-surface hover:border-sage-300',
          )}
        >
          <span className="block text-sm font-bold text-ink">{t(paceLabel[p])}</span>
          <span className="block text-[11px] text-ink-soft">{t(paceHint[p])}</span>
        </button>
      ))}
    </div>
  )
}

export function CurrencySelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const { lang } = useI18n()
  const countries = useCountries()
  const currencies = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of countries.data?.countries ?? []) for (const cur of c.currencies) if (!m.has(cur.code)) m.set(cur.code, currencyName(cur.code, cur.name, lang))
    if (!m.has(value)) m.set(value, value)
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [countries.data, lang, value])
  return (
    <SelectField label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {currencies.map(([code, name]) => (
        <option key={code} value={code}>
          {code} · {name}
        </option>
      ))}
    </SelectField>
  )
}

/** Label + hint around a group of controls (chips, radio cards) that has no single input to point a <label> at. */
export function FieldGroup({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-xs font-bold text-ink">{label}</div>
      {children}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  )
}

/**
 * Arrival and departure: with flight times the first and last days are planned around them; without,
 * they are half days unless the traveller says they are whole days.
 */
export function FlightTimes({ arriveAt, leaveAt, edgeFull, onChange }: { arriveAt: string; leaveAt: string; edgeFull: boolean; onChange: (patch: { arriveAt?: string; leaveAt?: string; edgeFull?: boolean }) => void }) {
  const { t } = useI18n()
  return (
    <div className="space-y-2">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField type="time" label={t('planner.form.arriveAt')} value={arriveAt} placeholder={t('form.optional')} onChange={(e) => onChange({ arriveAt: e.target.value })} hint={t('planner.form.arriveAtHint')} />
        <TextField type="time" label={t('planner.form.leaveAt')} value={leaveAt} placeholder={t('form.optional')} onChange={(e) => onChange({ leaveAt: e.target.value })} hint={t('planner.form.leaveAtHint')} />
      </div>
      {!arriveAt && !leaveAt && (
        <label className="flex items-start gap-2 text-xs text-ink-soft">
          <input type="checkbox" className="mt-0.5" checked={edgeFull} onChange={(e) => onChange({ edgeFull: e.target.checked })} />
          {t('planner.form.edgeFull')}
        </label>
      )}
    </div>
  )
}
