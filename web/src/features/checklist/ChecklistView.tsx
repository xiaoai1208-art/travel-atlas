import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowDown, ArrowUp, Check, ListChecks, ListPlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { SelectField, TextField } from '../../components/ui/Field'
import { ErrorState, LoadingState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'
import { cn } from '../../lib/cn'
import { useChecklist, useChecklistMutations } from './queries'
import { CHECKLIST_CATEGORIES } from './types'
import { checklistTitle } from './templateText'
import { useTrip } from '../trips/queries'
import { useCountry } from '../explore/queries'
import type { ChecklistCategory, ChecklistItem } from './types'
import { tripCountries } from '../trips/countries'

export const checklistCategoryLabel: Record<ChecklistCategory, MessageKey> = {
  documents: 'checklist.cat.documents',
  bookings: 'checklist.cat.bookings',
  packing: 'checklist.cat.packing',
  health: 'checklist.cat.health',
  electronics: 'checklist.cat.electronics',
  money: 'checklist.cat.money',
  todo: 'checklist.cat.todo',
  other: 'checklist.cat.other',
}

const SHOW_LABEL: Record<'all' | 'open' | 'done', MessageKey> = { all: 'checklist.show.all', open: 'checklist.show.open', done: 'checklist.show.done' }

export function Progress({ items }: { items: ChecklistItem[] }) {
  const { t } = useI18n()
  const done = items.filter((x) => x.done).length
  const pct = items.length ? Math.round((done / items.length) * 100) : 0
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="flex items-center gap-1.5 font-bold text-ink">
          <ListChecks className="size-4" aria-hidden /> {t('checklist.progress')}
        </span>
        <span className="font-bold text-ink">{t('checklist.progressValue', { pct, done, total: items.length })}</span>
      </div>
      <div className="h-2 rounded-full bg-sage-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('checklist.progress')}>
        <div className="h-2 rounded-full bg-sage-500 transition-[width]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

function ItemRow({
  item,
  index,
  count,
  m,
  onDelete,
  reorder,
}: {
  item: ChecklistItem
  index: number
  count: number
  m: ReturnType<typeof useChecklistMutations>
  onDelete: () => void
  reorder: boolean
}) {
  const { t, lang } = useI18n()
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(item.title)
  const [category, setCategory] = useState(item.category)
  const [assignee, setAssignee] = useState(item.assignee)
  if (editing) {
    return (
      <li className="rounded-card border border-sage-300 bg-surface p-3">
        <div className="grid gap-2 sm:grid-cols-[1fr_10rem_8rem]">
          <TextField label={t('checklist.form.title')} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          <SelectField label={t('checklist.form.category')} value={category} onChange={(e) => setCategory(e.target.value as ChecklistCategory)}>
            {CHECKLIST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(checklistCategoryLabel[c])}
              </option>
            ))}
          </SelectField>
          <TextField label={t('checklist.form.assignee')} value={assignee} onChange={(e) => setAssignee(e.target.value)} maxLength={80} />
        </div>
        <div className="mt-2 flex gap-2">
          <Button
            size="sm"
            icon={<Check className="size-3.5" />}
            disabled={!title.trim()}
            loading={m.update.isPending}
            onClick={() => m.update.mutate({ id: item.id, title: title.trim(), category, assignee: assignee.trim() }, { onSuccess: () => setEditing(false) })}
          >
            {t('action.save')}
          </Button>
          <Button size="sm" variant="secondary" icon={<X className="size-3.5" />} onClick={() => setEditing(false)}>
            {t('action.cancel')}
          </Button>
        </div>
      </li>
    )
  }
  return (
    <li className="flex items-center gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-card">
      <input
        type="checkbox"
        className="size-5 shrink-0 cursor-pointer rounded accent-sage-500"
        checked={item.done}
        onChange={(e) => m.update.mutate({ id: item.id, done: e.target.checked })}
        aria-label={t(item.done ? 'checklist.markUndone' : 'checklist.markDone', { title: item.title })}
      />
      <div className="min-w-0 flex-1">
        <div className={cn('font-bold', item.done ? 'text-muted line-through' : 'text-ink')}>{checklistTitle(item.title, lang)}</div>
        <div className="text-[11px] text-ink-soft">
          {t(checklistCategoryLabel[item.category])}
          {item.assignee && ` · ${item.assignee}`}
        </div>
      </div>
      <div className="flex shrink-0 gap-1">
        {reorder && (
          <>
            <IconButton label={t('activity.up')} disabled={index === 0 || m.move.isPending} onClick={() => m.move.mutate({ id: item.id, dir: -1 })}>
              <ArrowUp className="size-4" />
            </IconButton>
            <IconButton label={t('activity.down')} disabled={index === count - 1 || m.move.isPending} onClick={() => m.move.mutate({ id: item.id, dir: 1 })}>
              <ArrowDown className="size-4" />
            </IconButton>
          </>
        )}
        <IconButton label={t('action.edit')} onClick={() => setEditing(true)}>
          <Pencil className="size-4" />
        </IconButton>
        <IconButton label={t('action.delete')} tone="danger" onClick={onDelete}>
          <Trash2 className="size-4" />
        </IconButton>
      </div>
    </li>
  )
}

/** The full checklist for one trip (checklist page). */
export function ChecklistView({ tripId }: { tripId: string }) {
  const { t, lang } = useI18n()
  const q = useChecklist(tripId)
  const m = useChecklistMutations(tripId)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<ChecklistCategory>('documents')
  const [assignee, setAssignee] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('all')
  const [cat, setCat] = useState<ChecklistCategory | ''>('')
  const [deleting, setDeleting] = useState<ChecklistItem | null>(null)
  const [templateMsg, setTemplateMsg] = useState<string | null>(null)
  // Budgeting in the destination's own currency usually means a trip at home: no passport / visa / adapter.
  const trip = useTrip(tripId)
  const country = useCountry(trip.data?.countryCode ?? '', !!trip.data?.countryCode)
  // A trip across borders always needs a passport.
  const looksDomestic = !!trip.data && tripCountries(trip.data).length <= 1 && !!country.data?.country.currencies.some((c) => c.code === trip.data!.currency)
  const [domestic, setDomestic] = useState<boolean | null>(null)
  const isDomestic = domestic ?? looksDomestic

  if (q.isPending) return <LoadingState />
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
  const items = q.data
  const shown = items.filter((x) => (filter === 'all' || (filter === 'done') === x.done) && (!cat || x.category === cat))
  const filtered = filter !== 'all' || cat !== ''

  function add(e: FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (!title.trim()) return
    m.add.mutate(
      { title: title.trim(), category, assignee: assignee.trim() },
      {
        onSuccess: () => {
          setTitle('')
          setSubmitted(false)
        },
      },
    )
  }

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <Progress items={items} />
      </Card>

      <Card className="p-5">
        <CardTitle icon={<Plus />}>{t('checklist.addTitle')}</CardTitle>
        <form onSubmit={add} noValidate className="space-y-3">
          <TextField label={t('checklist.form.title')} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} error={submitted && !title.trim() ? t('form.required') : undefined} />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label={t('checklist.form.category')} value={category} onChange={(e) => setCategory(e.target.value as ChecklistCategory)}>
              {CHECKLIST_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(checklistCategoryLabel[c])}
                </option>
              ))}
            </SelectField>
            <TextField label={t('checklist.form.assignee')} value={assignee} onChange={(e) => setAssignee(e.target.value)} maxLength={80} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" icon={<Plus className="size-4" />} loading={m.add.isPending}>
              {t('checklist.add')}
            </Button>
            <Button
              variant="secondary"
              icon={<ListPlus className="size-4" />}
              loading={m.template.isPending}
              onClick={() =>
                m.template.mutate({ lang, domestic: isDomestic }, { onSuccess: (r) => setTemplateMsg(r.added ? t('checklist.templateAdded', { n: r.added }) : t('checklist.templateNone')) })
              }
            >
              {t('checklist.template')}
            </Button>
            <label className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
              <input type="checkbox" checked={isDomestic} onChange={(e) => setDomestic(e.target.checked)} className="size-3.5 accent-sage-500" />
              {t('checklist.domestic')}
            </label>
            {templateMsg && <span className="text-xs text-ink-soft" role="status">{templateMsg}</span>}
          </div>
        </form>
      </Card>

      {items.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex rounded-full bg-sage-100 p-0.5 text-xs font-bold" role="radiogroup" aria-label={t('checklist.show')}>
            {(['all', 'open', 'done'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={filter === k}
                onClick={() => setFilter(k)}
                className={cn('rounded-full px-3 py-1', filter === k ? 'bg-sage-500 text-white' : 'text-ink-soft')}
              >
                {t(SHOW_LABEL[k])}
              </button>
            ))}
          </div>
          <SelectField label={t('checklist.form.category')} value={cat} onChange={(e) => setCat(e.target.value as ChecklistCategory | '')} wrapperClassName="w-44" className="!min-h-8 !py-1 !text-xs">
            <option value="">{t('budget.allCategories')}</option>
            {CHECKLIST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(checklistCategoryLabel[c])}
              </option>
            ))}
          </SelectField>
        </div>
      )}

      {items.length === 0 ? (
        <p className="rounded-card border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-soft">{t('checklist.empty')}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-ink-soft">{t('checklist.noneShown')}</p>
      ) : (
        <ul className="space-y-2">
          {shown.map((item, i) => (
            <ItemRow key={item.id} item={item} index={i} count={shown.length} m={m} onDelete={() => setDeleting(item)} reorder={!filtered} />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deleting !== null}
        danger
        title={t('checklist.deleteTitle')}
        message={t('checklist.deleteBody', { title: deleting?.title ?? '' })}
        confirmLabel={t('action.delete')}
        busy={m.remove.isPending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && m.remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
      />
    </div>
  )
}

/** Compact card for the trip workspace tab (matches the design: progress, items, link to the full page). */
export function ChecklistTabCard({ tripId }: { tripId: string }) {
  const { t, lang } = useI18n()
  const q = useChecklist(tripId)
  const m = useChecklistMutations(tripId)
  return (
    <Card className="p-5">
      <CardTitle icon={<ListChecks />}>{t('trip.tab.checklist')}</CardTitle>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <p className="mb-3 text-xs text-ink-soft">{t('checklist.progressShort', { done: q.data.filter((x) => x.done).length, total: q.data.length })}</p>
          {q.data.length === 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-ink-soft">{t('checklist.empty')}</p>
              {/* The hint names this button: it has to be here too, not only on the full page. */}
              <Button variant="secondary" size="sm" icon={<ListPlus className="size-4" />} loading={m.template.isPending} onClick={() => m.template.mutate({ lang, domestic: false })}>
                {t('checklist.template')}
              </Button>
            </div>
          ) : (
            <ul className="space-y-2">
              {q.data.map((item) => (
                <li key={item.id} className="flex items-center gap-3 rounded-card border border-line px-4 py-3">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-sage-500"
                    checked={item.done}
                    onChange={(e) => m.update.mutate({ id: item.id, done: e.target.checked })}
                    aria-label={t(item.done ? 'checklist.markUndone' : 'checklist.markDone', { title: item.title })}
                  />
                  <div className="min-w-0">
                    <div className={cn('text-sm font-bold', item.done ? 'text-muted line-through' : 'text-ink')}>{checklistTitle(item.title, lang)}</div>
                    <div className="text-[11px] text-ink-soft">
                      {t(checklistCategoryLabel[item.category])}
                      {item.assignee && ` · ${item.assignee}`}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  )
}
