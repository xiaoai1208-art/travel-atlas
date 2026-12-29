import { useState } from 'react'
import { ArrowLeftRight, CalendarDays, History, Pencil, PieChart, Plus, RefreshCw, Scale, Trash2, TriangleAlert, Users, Wallet } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { SelectField, TextField } from '../../components/ui/Field'
import { StatTile } from '../../components/ui/StatTile'
import { ErrorState, LoadingState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney, formatNumber } from '../../lib/format'
import { CategoryDonut } from './CategoryDonut'
import { ExpenseForm } from './ExpenseForm'
import { expenseCategoryColor, expenseCategoryLabel } from './labels'
import { convert, useAddExpense, useBudget, useDeleteExpense, useReconvert, useUpdateExpense } from './queries'
import { useTrip } from '../trips/queries'
import { useTripMembers } from '../trips/members'
import { useCountry } from '../explore/queries'
import { EXPENSE_CATEGORIES } from './types'
import type { BudgetSummary, Expense, ExpenseCategory, FxResult } from './types'

export function BudgetTiles({ s }: { s: BudgetSummary }) {
  const { t, lang } = useI18n()
  const m = (v: number) => formatMoney(v, s.currency, lang)
  return (
    <div className="grid gap-2.5 sm:grid-cols-3">
      <StatTile label={t('budget.plannedTotal')} value={m(s.plannedTotal)} emphasis />
      <StatTile label={t('budget.actualTotal')} value={m(s.actualTotal)} emphasis />
      <StatTile
        label={t(s.remaining !== null && s.remaining < 0 ? 'budget.overBy' : 'budget.remaining')}
        value={s.remaining === null ? t('trip.noBudget') : <span className={s.remaining < 0 ? 'text-danger' : undefined}>{m(Math.abs(s.remaining))}</span>}
        hint={s.budget !== null ? t('budget.ofBudget', { budget: m(s.budget) }) : t('budget.setBudgetHint')}
        emphasis
      />
    </div>
  )
}

function PlannedVsActual({ s }: { s: BudgetSummary }) {
  const { t, lang } = useI18n()
  const m = (v: number) => formatMoney(v, s.currency, lang)
  if (s.byCategory.length === 0) return <p className="text-xs text-ink-soft">{t('budget.empty')}</p>
  return (
    <div className="overflow-x-auto">
    <table className="w-full whitespace-nowrap text-xs">
      <thead>
        <tr className="text-left text-ink-soft">
          <th className="py-1 font-bold">{t('budget.form.category')}</th>
          <th className="py-1 text-right font-bold">{t('budget.planned')}</th>
          <th className="py-1 text-right font-bold">{t('budget.actual')}</th>
          <th className="py-1 text-right font-bold">{t('budget.diff')}</th>
        </tr>
      </thead>
      <tbody>
        {s.byCategory.map((c) => {
          const diff = c.actual - c.planned
          return (
            <tr key={c.category} className="border-t border-line">
              <td className="py-1.5">
                <span className="mr-1.5 inline-block size-2.5 rounded-sm align-middle" style={{ background: expenseCategoryColor[c.category] }} aria-hidden />
                {t(expenseCategoryLabel[c.category])}
              </td>
              <td className="py-1.5 text-right">{m(c.planned)}</td>
              <td className="py-1.5 text-right">{m(c.actual)}</td>
              <td className={cn('py-1.5 text-right', c.planned > 0 && diff > 0 ? 'text-danger' : 'text-ink-soft')}>
                {c.planned > 0 ? `${diff > 0 ? '▲ ' : diff < 0 ? '▼ ' : ''}${m(Math.abs(diff))}` : '—'}
              </td>
            </tr>
          )
        })}
        <tr className="border-t-2 border-line-strong font-bold">
          <td className="py-1.5">{t('budget.total')}</td>
          <td className="py-1.5 text-right">{m(s.plannedTotal)}</td>
          <td className="py-1.5 text-right">{m(s.actualTotal)}</td>
          <td className="py-1.5 text-right text-ink-soft">—</td>
        </tr>
      </tbody>
    </table>
    </div>
  )
}

/** Actual spending per day: one series, so a single hue and the amount written on every row. */
function ByDay({ s }: { s: BudgetSummary }) {
  const { t, lang } = useI18n()
  const rows = s.byDay.filter((d) => d.actual > 0 || d.planned > 0)
  const max = Math.max(1, ...rows.map((d) => d.actual))
  if (rows.length === 0) return <p className="text-xs text-ink-soft">{t('budget.empty')}</p>
  return (
    <ul className="space-y-1.5">
      {rows.map((d) => (
        <li key={d.date ?? 'none'} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2 text-xs" title={`${t('budget.planned')}: ${formatMoney(d.planned, s.currency, lang)}`}>
          <span className="truncate text-ink-soft">{d.date ? formatDate(d.date, lang, { month: 'short', day: 'numeric', weekday: 'short' }) : t('budget.noDate')}</span>
          <span className="h-2.5 rounded-full bg-sage-100">
            <span className="block h-2.5 rounded-full bg-sage-500" style={{ width: `${(d.actual / max) * 100}%` }} />
          </span>
          <span className="font-bold text-ink">{formatMoney(d.actual, s.currency, lang)}</span>
        </li>
      ))}
    </ul>
  )
}

function ByPayer({ s }: { s: BudgetSummary }) {
  const { t, lang } = useI18n()
  const m = (v: number) => formatMoney(v, s.currency, lang)
  const named = s.byPayer.filter((p) => p.payer)
  return (
    <div className="space-y-2 text-xs">
      <div className="grid grid-cols-2 gap-2">
        <StatTile label={t('budget.perPerson')} value={m(s.perPerson)} hint={t('budget.perPersonHint', { n: s.travellers })} />
        <StatTile label={t('budget.perDay')} value={m(s.perDay)} hint={t('budget.perDayHint', { n: s.days })} />
      </div>
      {named.length > 0 ? (
        <ul className="divide-y divide-line">
          {s.byPayer.map((p) => (
            <li key={p.payer || '-'} className="flex justify-between py-1.5">
              <span className="text-ink">{p.payer || t('budget.noPayer')}</span>
              <span className="font-bold">{m(p.paid)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ink-soft">{t('budget.noPayers')}</p>
      )}
      {s.sharedTotal > 0 && <p className="text-ink-soft">{t('budget.sharedTotal', { total: m(s.sharedTotal), each: m(s.sharedTotal / s.travellers), n: s.travellers })}</p>}
      {s.settlement && s.settlement.transfers.length > 0 && (
        <div className="rounded-xl bg-sage-50 px-3 py-2">
          <div className="font-bold text-forest-700">{t('budget.settleTitle')}</div>
          <ul className="mt-1 space-y-0.5">
            {s.settlement.transfers.map((x, i) => (
              <li key={i} className="text-ink">
                {t('budget.settleLine', { from: x.from.startsWith('#') ? t('budget.otherTraveller', { n: x.from.slice(1) }) : x.from, to: x.to, amount: m(x.amount) })}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-ink-soft">{t('budget.settleHint', { share: m(s.settlement.share), n: s.settlement.people.length + s.settlement.unnamed })}</p>
        </div>
      )}
    </div>
  )
}

function ExpenseRow({ e, s, onEdit, onDelete }: { e: Expense; s: BudgetSummary; onEdit: () => void; onDelete: () => void }) {
  const { t, lang } = useI18n()
  const own = (v: number | null) => (v === null ? '—' : formatMoney(v, e.currency, lang))
  const trip = (v: number | null) => (v === null ? '—' : formatMoney(v, s.currency, lang))
  return (
    <li className="flex flex-wrap items-start gap-3 py-3">
      <span className="mt-1 inline-block size-2.5 shrink-0 rounded-sm" style={{ background: expenseCategoryColor[e.category] }} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="font-bold text-ink">{e.title}</div>
        <div className="text-xs text-ink-soft">
          {t(expenseCategoryLabel[e.category])}
          {e.spentOn && ` · ${formatDate(e.spentOn, lang)}`}
          {e.payer && ` · ${t('budget.paidBy', { name: e.payer })}`}
          {e.shared && ` · ${t('budget.shared')}`}
        </div>
        {e.notes && <div className="mt-0.5 text-xs text-muted">{e.notes}</div>}
        {e.converted === 'rate' && e.fx && (
          <div className="mt-0.5 text-xs text-muted">{t('budget.fxUsed', { rate: e.fx.rate, from: e.currency, to: e.fx.target, date: e.fx.date })}</div>
        )}
        {e.converted === 'missing' && (
          <div className="mt-0.5 flex items-center gap-1 text-xs text-warning">
            <TriangleAlert className="size-3" aria-hidden /> {t('budget.notConverted')}
          </div>
        )}
      </div>
      <div className="text-right text-xs">
        <div>
          <span className="text-ink-soft">{t('budget.planned')} </span>
          {own(e.planned)}
        </div>
        <div className="font-bold">
          <span className="font-normal text-ink-soft">{t('budget.actual')} </span>
          {own(e.actual)}
        </div>
        {e.currency !== s.currency && e.converted === 'rate' && <div className="text-xs text-muted">≈ {trip(e.actualInTrip ?? e.plannedInTrip)}</div>}
      </div>
      {e.fromItinerary ? (
        <span className="self-center rounded-full bg-sage-100 px-2 py-0.5 text-xs font-bold text-forest-700" title={t('budget.fromItineraryHint')}>
          {t('budget.fromItinerary')}
        </span>
      ) : (
        <div className="flex gap-1">
          <IconButton label={t('action.edit')} onClick={onEdit}>
            <Pencil className="size-4" />
          </IconButton>
          <IconButton label={t('action.delete')} tone="danger" onClick={onDelete}>
            <Trash2 className="size-4" />
          </IconButton>
        </div>
      )}
    </li>
  )
}

function History_({ s, tripId, local, payers }: { s: BudgetSummary; tripId: string; local: string | null; payers: string[] }) {
  const { t } = useI18n()
  const [filter, setFilter] = useState<ExpenseCategory | ''>('')
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Expense | null>(null)
  const update = useUpdateExpense(tripId)
  const del = useDeleteExpense(tripId)
  const list = s.expenses.filter((e) => !filter || e.category === filter)
  return (
    <Card className="p-5">
      <CardTitle
        icon={<History />}
        actions={
          <SelectField label={t('budget.filter')} value={filter} onChange={(e) => setFilter(e.target.value as ExpenseCategory | '')} wrapperClassName="w-40" className="!min-h-8 !py-1 !text-xs">
            <option value="">{t('budget.allCategories')}</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(expenseCategoryLabel[c])}
              </option>
            ))}
          </SelectField>
        }
      >
        {t('budget.history')}
      </CardTitle>
      {list.length === 0 ? (
        <p className="text-sm text-ink-soft">{s.expenses.length === 0 ? t('budget.empty') : t('budget.noneInCategory')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((e) =>
            editing === e.id ? (
              <li key={e.id} className="py-3">
                <ExpenseForm
                  tripCurrency={s.currency}
                  localCurrency={local}
                  payers={payers}
                  initial={e}
                  busy={update.isPending}
                  onCancel={() => setEditing(null)}
                  onSubmit={async (input) => {
                    await update.mutateAsync({ id: e.id, ...input })
                    setEditing(null)
                  }}
                />
              </li>
            ) : (
              <ExpenseRow key={e.id} e={e} s={s} onEdit={() => setEditing(e.id)} onDelete={() => setDeleting(e)} />
            ),
          )}
        </ul>
      )}
      <ConfirmDialog
        open={deleting !== null}
        danger
        title={t('budget.deleteTitle')}
        message={t('budget.deleteBody', { title: deleting?.title ?? '' })}
        confirmLabel={t('action.delete')}
        busy={del.isPending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && del.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
      />
    </Card>
  )
}

function Converter({ tripCurrency, localCurrency }: { tripCurrency: string; localCurrency: string | null }) {
  const { t, lang } = useI18n()
  // The destination's money first (1,000,000 VND → MYR on a Vietnam trip).
  const [amount, setAmount] = useState(localCurrency && localCurrency !== tripCurrency ? '100000' : '100')
  const [from, setFrom] = useState(localCurrency && localCurrency !== tripCurrency ? localCurrency : tripCurrency === 'USD' ? 'MYR' : 'USD')
  const [to, setTo] = useState(tripCurrency)
  const [date, setDate] = useState('')
  const [res, setRes] = useState<FxResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    setErr(null)
    try {
      setRes(await convert(Number(amount) || 0, from.toUpperCase(), to.toUpperCase(), date || undefined))
    } catch (e) {
      setRes(null)
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="p-5">
      <CardTitle icon={<ArrowLeftRight />}>{t('budget.converter')}</CardTitle>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <TextField type="number" min={0} label={t('budget.conv.amount')} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <TextField label={t('budget.conv.from')} value={from} maxLength={3} onChange={(e) => setFrom(e.target.value.toUpperCase())} />
        <TextField label={t('budget.conv.to')} value={to} maxLength={3} onChange={(e) => setTo(e.target.value.toUpperCase())} />
        <TextField type="date" label={t('budget.conv.date')} value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button size="sm" loading={busy} onClick={() => void run()}>
          {t('budget.conv.go')}
        </Button>
        {res && (
          <span className="text-sm">
            <b>
              {formatNumber(res.amount, lang, 2)} {res.from}
            </b>{' '}
            = <b>{formatMoney(res.result, res.to, lang)}</b> <span className="text-ink-soft">({res.to})</span>
            <span className="ml-2 text-xs text-muted">{t('budget.conv.rate', { rate: res.rate.rate, from: res.from, to: res.to, date: res.rate.date })}</span>
          </span>
        )}
        {err && <span className="text-xs text-danger">{err}</span>}
      </div>
      <p className="mt-2 text-xs text-muted">{t('budget.conv.source')}</p>
    </Card>
  )
}

/** The full budget for one trip (budget page). */
/** Cost categories with no amount yet: the app has no price data, so it never fills them in by itself. */
export function missingCategories(s: BudgetSummary): ExpenseCategory[] {
  const filled = new Set(s.byCategory.filter((c) => c.planned > 0 || c.actual > 0).map((c) => c.category))
  return EXPENSE_CATEGORIES.filter((c) => c !== 'other' && !filled.has(c))
}

/** "Budget not checked yet": which kinds of cost have no amount, so a budget is not mistaken for a costing. */
/** Spent more than the budget: said outright, with the amount (not as "-RM 1,310 left"). */
export function BudgetOver({ s, className }: { s: BudgetSummary; className?: string }) {
  const { t, lang } = useI18n()
  // Not spent yet, but the plan (stays booked at RM 2,500 on a RM 2,000 budget) already goes over.
  if (s.budget !== null && (s.remaining === null || s.remaining >= 0) && s.forecastTotal > s.budget)
    return (
      <div className={cn('flex items-center gap-2 rounded-xl border border-warning/50 bg-amber-50 px-4 py-3 text-sm font-bold text-warning', className)} role="status">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        {t('budget.forecastOver', { amount: formatMoney(s.forecastTotal - s.budget, s.currency, lang), total: formatMoney(s.forecastTotal, s.currency, lang), budget: formatMoney(s.budget, s.currency, lang) })}
      </div>
    )
  if (s.remaining === null || s.remaining >= 0 || s.budget === null) return null
  const pct = s.budget > 0 ? Math.round((-s.remaining / s.budget) * 100) : null
  return (
    <div className={cn('flex items-center gap-2 rounded-xl border border-danger/40 px-4 py-3 text-sm font-bold text-danger', className)} role="status">
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      {t('budget.overTitle', { amount: formatMoney(-s.remaining, s.currency, lang), budget: formatMoney(s.budget, s.currency, lang) })}
      {pct !== null && <span className="font-normal">{t('budget.overPct', { p: pct })}</span>}
    </div>
  )
}

export function BudgetUnchecked({ s, className }: { s: BudgetSummary; className?: string }) {
  const { t, lang } = useI18n()
  const missing = missingCategories(s)
  if (missing.length === 0) return null
  const over = s.remaining !== null && s.remaining < 0
  return (
    <div className={cn('rounded-xl bg-amber-50 px-4 py-3 text-xs text-warning', className)}>
      <p className="flex items-center gap-2 font-bold">
        <TriangleAlert className="size-4 shrink-0" aria-hidden /> {t(over ? 'budget.uncheckedOverTitle' : 'budget.uncheckedTitle')}
      </p>
      <p className="mt-1 text-ink-soft">{t('budget.uncheckedBody', { list: missing.map((c) => t(expenseCategoryLabel[c])).join(lang === 'zh' ? '、' : ', ') })}</p>
    </div>
  )
}

export function BudgetView({ tripId }: { tripId: string }) {
  const { t, lang } = useI18n()
  const q = useBudget(tripId)
  const add = useAddExpense(tripId)
  const reconvert = useReconvert(tripId)
  const [measure, setMeasure] = useState<'actual' | 'planned'>('actual')
  // The destination's currency (VND for Vietnam) and the people who can pay (trip members, earlier payers).
  const trip = useTrip(tripId)
  const country = useCountry(trip.data?.countryCode ?? '', !!trip.data?.countryCode)
  const local = country.data?.country.currencies[0]?.code ?? null
  const today = new Date().toISOString().slice(0, 10)
  const travelling = !!trip.data && today >= trip.data.startDate && today <= trip.data.endDate
  const members = useTripMembers(tripId)
  const payers = [...new Set([...(members.data?.members ?? []).map((x) => x.name), ...(q.data?.expenses ?? []).map((e) => e.payer)].filter(Boolean))]
  if (q.isPending) return <LoadingState />
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
  const s = q.data
  return (
    <div className="space-y-5">
      <BudgetTiles s={s} />
      <BudgetOver s={s} />
      <BudgetUnchecked s={s} />
      {(s.unconverted > 0 || s.stale > 0) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-xs text-warning">
          <TriangleAlert className="size-4" aria-hidden />
          <span className="flex-1">{t('budget.unconvertedWarning', { n: s.unconverted, currency: s.currency })}</span>
          <Button size="sm" variant="secondary" icon={<RefreshCw className="size-3.5" />} loading={reconvert.isPending} onClick={() => reconvert.mutate()}>
            {t('budget.reconvert')}
          </Button>
        </div>
      )}
      <Card className="p-5">
        <CardTitle icon={<Plus />}>{t('budget.addTitle')}</CardTitle>
        <ExpenseForm key={local ?? 'none'} tripCurrency={s.currency} localCurrency={local} travelling={travelling} payers={payers} busy={add.isPending} onSubmit={(input) => add.mutateAsync(input)} />
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <CardTitle
            icon={<PieChart />}
            actions={
              <div className="flex rounded-full bg-sage-100 p-0.5 text-xs font-bold" role="radiogroup" aria-label={t('budget.donutMeasure')}>
                {(['actual', 'planned'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={measure === k}
                    onClick={() => setMeasure(k)}
                    className={cn('rounded-full px-2.5 py-1', measure === k ? 'bg-sage-500 text-white' : 'text-ink-soft')}
                  >
                    {t(k === 'actual' ? 'budget.actual' : 'budget.planned')}
                  </button>
                ))}
              </div>
            }
          >
            {t('budget.byCategory')}
          </CardTitle>
          <CategoryDonut summary={s} measure={measure} />
        </Card>
        <Card className="p-5">
          <CardTitle icon={<Scale />}>{t('budget.compare')}</CardTitle>
          <PlannedVsActual s={s} />
          <p className="mt-3 text-xs text-muted">{t('budget.forecast', { total: formatMoney(s.forecastTotal, s.currency, lang) })}</p>
        </Card>
        <Card className="p-5">
          <CardTitle icon={<CalendarDays />}>{t('budget.byDay')}</CardTitle>
          <ByDay s={s} />
        </Card>
        <Card className="p-5">
          <CardTitle icon={<Users />}>{t('budget.people')}</CardTitle>
          <ByPayer s={s} />
        </Card>
      </div>
      <History_ s={s} tripId={tripId} local={local} payers={payers} />
      <Converter key={local ?? 'none'} tripCurrency={s.currency} localCurrency={local} />
    </div>
  )
}

/** Compact card for the trip workspace tab (matches the design: totals + link to the full page). */
export function BudgetTabCard({ tripId }: { tripId: string }) {
  const { t, lang } = useI18n()
  const q = useBudget(tripId)
  return (
    <Card className="p-5">
      <CardTitle icon={<Wallet />}>{t('trip.tab.budget')}</CardTitle>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <BudgetTiles s={q.data} />
          {q.data.expenses.length === 0 ? (
            <p className="mt-3 text-sm text-ink-soft">{t('budget.empty')}</p>
          ) : (
            <ul className="mt-3 divide-y divide-line text-sm">
              {[...q.data.expenses]
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                .slice(0, 4)
                .map((e) => (
                  <li key={e.id} className="flex justify-between gap-3 py-1.5">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: expenseCategoryColor[e.category] }} aria-hidden />
                      <span className="truncate">{e.title}</span>
                    </span>
                    <span className="shrink-0 font-bold">{formatMoney(e.actual ?? e.planned ?? 0, e.currency, lang)}</span>
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
    </Card>
  )
}
