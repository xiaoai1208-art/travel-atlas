import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, Save } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field'
import { useI18n } from '../../i18n/I18nProvider'
import { api } from '../../lib/api'
import { currencyName, formatMoney } from '../../lib/format'
import { expenseCategoryLabel } from './labels'
import { convert } from './queries'
import { EXPENSE_CATEGORIES } from './types'
import type { Expense, ExpenseCategory, ExpenseInput } from './types'

type Draft = { title: string; category: ExpenseCategory; payer: string; spentOn: string; planned: string; actual: string; currency: string; shared: boolean; notes: string }

const toDraft = (e: Expense | null, currency: string): Draft => ({
  title: e?.title ?? '',
  category: e?.category ?? 'flights',
  payer: e?.payer ?? '',
  spentOn: e?.spentOn ?? '',
  planned: e?.planned !== null && e?.planned !== undefined ? String(e.planned) : '',
  actual: e?.actual !== null && e?.actual !== undefined ? String(e.actual) : '',
  currency: e?.currency ?? currency,
  shared: e?.shared ?? false,
  notes: e?.notes ?? '',
})

const num = (s: string) => (s.trim() === '' ? null : Number(s))

function errorsOf(d: Draft) {
  const e: Partial<Record<'title' | 'planned' | 'actual', 'form.required' | 'form.nonNegative' | 'budget.amountRequired'>> = {}
  if (!d.title.trim()) e.title = 'form.required'
  for (const k of ['planned', 'actual'] as const) {
    const v = num(d[k])
    if (v !== null && (!Number.isFinite(v) || v < 0)) e[k] = 'form.nonNegative'
  }
  if (num(d.planned) === null && num(d.actual) === null && !e.planned && !e.actual) e.actual = 'budget.amountRequired'
  return e
}

/** Frankfurter currencies (falls back to the trip currency only while loading). */
function useFxCurrencies() {
  return useQuery({
    queryKey: ['fx', 'currencies'],
    queryFn: () => api<{ currencies: Array<{ code: string; name: string }> }>('/fx/currencies').then((r) => r.currencies),
    staleTime: 86_400_000,
  })
}

function ConversionPreview({ amount, from, to, date }: { amount: number | null; from: string; to: string; date: string }) {
  const { t, lang } = useI18n()
  const [debounced, setDebounced] = useState({ amount, from, date })
  useEffect(() => {
    const h = setTimeout(() => setDebounced({ amount, from, date }), 500)
    return () => clearTimeout(h)
  }, [amount, from, date])
  const q = useQuery({
    queryKey: ['fx', 'convert', debounced.amount, debounced.from, to, debounced.date],
    queryFn: () => convert(debounced.amount ?? 0, debounced.from, to, debounced.date || undefined),
    enabled: from !== to && debounced.amount !== null && debounced.amount > 0,
    retry: false,
    staleTime: 3_600_000,
  })
  if (from === to || amount === null || amount <= 0) return null
  if (q.isError) return <p className="text-xs text-warning">{t('budget.fxUnavailable', { from, to })}</p>
  if (!q.data) return <p className="text-xs text-muted">{t('budget.fxLoading')}</p>
  return (
    <p className="text-xs text-ink-soft">
      {t('budget.fxPreview', {
        value: formatMoney(q.data.result, to, lang),
        rate: q.data.rate.rate,
        from,
        to,
        date: q.data.rate.date,
      })}
    </p>
  )
}

export function ExpenseForm({
  tripCurrency,
  localCurrency = null,
  travelling = false,
  payers = [],
  initial = null,
  busy,
  onSubmit,
  onCancel,
}: {
  tripCurrency: string
  /** The destination's currency: listed right after the trip's, and the default while travelling. */
  localCurrency?: string | null
  /** The trip is on now (today between its first and last day). */
  travelling?: boolean
  /** Names to pick the payer from (trip members, earlier payers). */
  payers?: string[]
  initial?: Expense | null
  busy: boolean
  onSubmit: (input: ExpenseInput) => Promise<unknown>
  onCancel?: () => void
}) {
  const { t, lang } = useI18n()
  // While the trip is on, new expenses are usually in the local money.
  const defaultCurrency = localCurrency && travelling ? localCurrency : tripCurrency
  const [d, setD] = useState<Draft>(() => toDraft(initial, defaultCurrency))
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const currencies = useFxCurrencies()
  const errors = errorsOf(d)
  const show = (k: keyof typeof errors) => (submitted && errors[k] ? t(errors[k]!) : undefined)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  const codes = [...new Set([tripCurrency, ...(localCurrency ? [localCurrency] : []), d.currency, ...(currencies.data ?? []).map((c) => c.code)])]
  const names = new Map((currencies.data ?? []).map((c) => [c.code, c.name]))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    setServerError(null)
    if (Object.keys(errors).length) return
    try {
      await onSubmit({
        title: d.title.trim(),
        category: d.category,
        payer: d.payer.trim(),
        spentOn: d.spentOn || null,
        planned: num(d.planned),
        actual: num(d.actual),
        currency: d.currency,
        shared: d.shared,
        notes: d.notes,
      })
      if (!initial) {
        setD({ ...toDraft(null, defaultCurrency), category: d.category, payer: d.payer, spentOn: d.spentOn, currency: d.currency })
        setSubmitted(false)
      }
    } catch (err) {
      setServerError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <TextField label={t('budget.form.title')} value={d.title} onChange={(e) => set('title', e.target.value)} error={show('title')} maxLength={160} />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={t('budget.form.category')} value={d.category} onChange={(e) => set('category', e.target.value as ExpenseCategory)}>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(expenseCategoryLabel[c])}
            </option>
          ))}
        </SelectField>
        <TextField label={t('budget.form.payer')} value={d.payer} onChange={(e) => set('payer', e.target.value)} maxLength={80} list={payers.length ? `payers-${initial?.id ?? 'new'}` : undefined} hint={payers.length ? t('budget.form.payerHint') : undefined} />
        {payers.length > 0 && (
          <datalist id={`payers-${initial?.id ?? 'new'}`}>
            {payers.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField type="number" min={0} step="0.01" inputMode="decimal" label={t('budget.planned')} value={d.planned} onChange={(e) => set('planned', e.target.value)} error={show('planned')} placeholder="0" />
        <TextField type="number" min={0} step="0.01" inputMode="decimal" label={t('budget.actual')} value={d.actual} onChange={(e) => set('actual', e.target.value)} error={show('actual')} placeholder="0" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={t('budget.form.currency')} value={d.currency} onChange={(e) => set('currency', e.target.value)}>
          {codes.map((c) => (
            <option key={c} value={c}>
              {c} · {currencyName(c, names.get(c) ?? c, lang)}
            </option>
          ))}
        </SelectField>
        <TextField type="date" label={t('budget.form.date')} value={d.spentOn} onChange={(e) => set('spentOn', e.target.value)} hint={t('budget.form.dateHint')} />
      </div>
      <ConversionPreview amount={num(d.actual) ?? num(d.planned)} from={d.currency} to={tripCurrency} date={d.spentOn} />
      <TextAreaField label={t('budget.form.notes')} value={d.notes} onChange={(e) => set('notes', e.target.value)} rows={2} maxLength={5000} />
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" className="size-4 accent-sage-500" checked={d.shared} onChange={(e) => set('shared', e.target.checked)} />
        {t('budget.form.shared')}
      </label>
      {serverError && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">
          {serverError}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" loading={busy} icon={initial ? <Save className="size-4" /> : <Plus className="size-4" />}>
          {initial ? t('action.save') : t('budget.add')}
        </Button>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            {t('action.cancel')}
          </Button>
        )}
      </div>
      <p className="text-[11px] text-muted">{t('budget.form.amountsHint', { currency: tripCurrency })}</p>
    </form>
  )
}
