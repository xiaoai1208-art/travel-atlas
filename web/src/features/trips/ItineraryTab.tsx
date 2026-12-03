import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Clock, ExternalLink, MapPin, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { SelectField, TextAreaField } from '../../components/ui/Field'
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge'
import { useAutosave } from '../../hooks/useAutosave'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney } from '../../lib/format'
import { ActivityEditor, ActivityFields, draftErrors, emptyDraft, inputFromDraft, transportLabel } from './ActivityEditor'
import type { ActivityDraft } from './ActivityEditor'
import { patchDayNotes, patchTripNotes, useAddActivity, useDeleteActivity, useMoveActivity } from './queries'
import { SaveIndicator } from './SaveIndicator'
import type { Activity, TripDay, TripDetail } from './types'
import { useActivityLocalizer } from './useLocalized'

export function dayLabel(day: Pick<TripDay, 'dayIndex' | 'date'>, lang: 'zh' | 'en', t: ReturnType<typeof useI18n>['t']) {
  return `${t('trip.dayN', { n: day.dayIndex + 1 })} · ${formatDate(day.date, lang, { month: 'long', day: 'numeric', weekday: 'short' })}`
}

function ActivityRow({ trip, day, activity, index }: { trip: TripDetail; day: TripDay; activity: Activity; index: number }) {
  const { t, lang } = useI18n()
  const qc = useQueryClient()
  const move = useMoveActivity(trip.id)
  const del = useDeleteActivity(trip.id)
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const count = day.activities.length
  const loc = useActivityLocalizer(trip.days)

  const meta = [
    activity.transportMode ? t(transportLabel[activity.transportMode]) : null,
    activity.durationMin ? t('activity.minutes', { n: activity.durationMin }) : null,
    activity.cost !== null ? formatMoney(activity.cost, activity.costCurrency ?? trip.currency, lang) : null,
  ].filter(Boolean)

  return (
    <li className="rounded-card border border-line bg-surface p-4 shadow-card">
      <div className="flex gap-4">
        <div className="w-12 shrink-0 pt-0.5 text-sm font-bold text-ink">{activity.startTime ?? <span className="text-muted">--:--</span>}</div>
        <div className="min-w-0 flex-1">
          <div className="font-bold text-ink">{loc.title(activity)}</div>
          {meta.length > 0 && <div className="mt-0.5 text-xs text-ink-soft">{meta.join(' · ')}</div>}
          {(activity.placeName || activity.address) && (
            <div className="mt-0.5 flex items-start gap-1 text-xs text-ink-soft">
              <MapPin className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span>{[loc.placeName(activity), activity.address].filter(Boolean).join(' · ')}</span>
            </div>
          )}
          {activity.description && <p className="mt-1 text-xs whitespace-pre-line text-ink-soft">{activity.description}</p>}
          {activity.notes && <p className="mt-1 text-xs whitespace-pre-line text-ink">{loc.notes(activity.notes)}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {activity.sourceProvider ? <ProvenanceBadge kind="verified" source={activity.sourceProvider} /> : <ProvenanceBadge kind="user" />}
            {activity.durationMin !== null && activity.durationProvenance === 'estimated' && <ProvenanceBadge kind="estimated" />}
            {activity.sourceUrl && (
              <a href={activity.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[11px] text-ink-soft underline">
                {t('activity.source')} <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-start justify-end gap-1.5">
          <IconButton label={t('activity.up')} disabled={index === 0 || move.isPending} onClick={() => move.mutate({ activityId: activity.id, dayId: day.id, index: index - 1 })}>
            <ArrowUp className="size-4" />
          </IconButton>
          <IconButton label={t('activity.down')} disabled={index === count - 1 || move.isPending} onClick={() => move.mutate({ activityId: activity.id, dayId: day.id, index: index + 1 })}>
            <ArrowDown className="size-4" />
          </IconButton>
          <IconButton label={editing ? t('activity.closeEdit') : t('activity.edit')} onClick={() => setEditing((v) => !v)}>
            {editing ? <X className="size-4" /> : <Pencil className="size-4" />}
          </IconButton>
          <IconButton label={t('action.delete')} tone="danger" onClick={() => setConfirm(true)}>
            <Trash2 className="size-4" />
          </IconButton>
        </div>
      </div>
      {trip.days.length > 1 && (
        <div className="mt-2 flex items-center justify-end gap-2 text-xs text-ink-soft">
          <label htmlFor={`move-${activity.id}`}>{t('activity.moveTo')}</label>
          <select
            id={`move-${activity.id}`}
            className="field-control !min-h-8 !w-auto !py-1 !text-xs"
            value={day.id}
            disabled={move.isPending}
            onChange={(e) => {
              const target = trip.days.find((d) => d.id === e.target.value)
              if (target) move.mutate({ activityId: activity.id, dayId: target.id, index: target.activities.length })
            }}
          >
            {trip.days.map((d) => (
              <option key={d.id} value={d.id}>
                {dayLabel(d, lang, t)}
              </option>
            ))}
          </select>
        </div>
      )}
      {editing && (
        <ActivityEditor tripId={trip.id} activity={activity} currency={trip.currency} onSaved={() => void qc.invalidateQueries({ queryKey: ['trip', trip.id] })} />
      )}
      <ConfirmDialog
        open={confirm}
        title={t('activity.deleteTitle')}
        message={t('activity.deleteMessage', { name: activity.title })}
        confirmLabel={t('action.delete')}
        busy={del.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate(activity.id, { onSuccess: () => setConfirm(false) })}
      />
    </li>
  )
}

function DayNotes({ tripId, day }: { tripId: string; day: TripDay }) {
  const { t } = useI18n()
  const [notes, setNotes] = useState(day.notes)
  const status = useAutosave(notes, (v) => patchDayNotes(tripId, day.id, v))
  return (
    <div className="mt-2">
      <div className="mb-1 flex items-center justify-between">
        <label htmlFor={`daynotes-${day.id}`} className="text-[11px] font-bold text-ink-soft">
          {t('trip.dayNotes')}
        </label>
        <SaveIndicator status={status} />
      </div>
      <textarea id={`daynotes-${day.id}`} value={notes} onChange={(e) => setNotes(e.target.value)} className="field-control min-h-12 resize-y text-xs" placeholder={t('trip.dayNotesPlaceholder')} />
    </div>
  )
}

function DaySection({ trip, day }: { trip: TripDetail; day: TripDay }) {
  const { t, lang } = useI18n()
  const [showNotes, setShowNotes] = useState(!!day.notes)
  const total = day.activities.reduce((s, a) => s + (a.cost !== null && (a.costCurrency ?? trip.currency) === trip.currency ? a.cost : 0), 0)
  return (
    <section className="border-l-2 border-sage-300 pl-4" aria-labelledby={`day-${day.id}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 id={`day-${day.id}`} className="text-[15px] font-medium text-ink">
          {dayLabel(day, lang, t)}
        </h3>
        <div className="flex items-center gap-3 text-xs text-ink-soft">
          {total > 0 && <span>{t('trip.dayCost', { amount: formatMoney(total, trip.currency, lang) })}</span>}
          {!showNotes && (
            <button type="button" className="font-bold text-ink-soft hover:text-ink" onClick={() => setShowNotes(true)}>
              + {t('trip.dayNotes')}
            </button>
          )}
        </div>
      </div>
      {day.activities.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-3 text-xs text-muted">{t('trip.dayEmpty')}</p>
      ) : (
        <ol className="space-y-2.5">
          {day.activities.map((a, i) => (
            <ActivityRow key={a.id} trip={trip} day={day} activity={a} index={i} />
          ))}
        </ol>
      )}
      {showNotes && <DayNotes tripId={trip.id} day={day} />}
    </section>
  )
}

function AddActivity({ trip }: { trip: TripDetail }) {
  const { t, lang } = useI18n()
  const add = useAddActivity(trip.id)
  const [dayId, setDayId] = useState(trip.days[0]?.id ?? '')
  const [draft, setDraft] = useState<ActivityDraft>(emptyDraft)
  const [submitted, setSubmitted] = useState(false)

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (Object.keys(draftErrors(draft)).length || !dayId) return
    add.mutate(
      { dayId, input: inputFromDraft(draft, trip.currency) },
      {
        onSuccess: () => {
          setDraft(emptyDraft)
          setSubmitted(false)
        },
      },
    )
  }

  return (
    <Card className="p-5">
      <CardTitle icon={<Plus />}>{t('activity.add')}</CardTitle>
      <form onSubmit={onSubmit} noValidate className="space-y-3">
        <SelectField label={t('activity.form.day')} value={dayId} onChange={(e) => setDayId(e.target.value)}>
          {trip.days.map((d) => (
            <option key={d.id} value={d.id}>
              {dayLabel(d, lang, t)}
            </option>
          ))}
        </SelectField>
        <ActivityFields draft={draft} onChange={setDraft} showErrors={submitted} currency={trip.currency} />
        {add.error && (
          <p className="text-sm text-danger" role="alert">
            {add.error.message}
          </p>
        )}
        <Button type="submit" loading={add.isPending} icon={<Plus className="size-4" />}>
          {t('activity.add')}
        </Button>
      </form>
    </Card>
  )
}

export function ItineraryTab({ trip }: { trip: TripDetail }) {
  const { t } = useI18n()
  const totalActivities = trip.days.reduce((s, d) => s + d.activities.length, 0)
  return (
    <div className="space-y-5">
      <Card className="p-5">
        <CardTitle icon={<Clock />}>{t('trip.tab.itinerary')}</CardTitle>
        <p className={cn('mb-4 text-xs text-ink-soft')}>{t('trip.itineraryHint', { n: totalActivities })}</p>
        <div className="space-y-6">
          {trip.days.map((d) => (
            <DaySection key={d.id} trip={trip} day={d} />
          ))}
        </div>
      </Card>
      <AddActivity trip={trip} />
    </div>
  )
}

export function NotesTab({ trip }: { trip: TripDetail }) {
  const { t } = useI18n()
  const [notes, setNotes] = useState(trip.notes)
  const status = useAutosave(notes, (v) => patchTripNotes(trip.id, v))
  return (
    <Card className="p-5">
      <CardTitle actions={<SaveIndicator status={status} />}>{t('trip.tab.notes')}</CardTitle>
      <TextAreaField label={t('trip.notesLabel')} hint={t('trip.notesHint')} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-80" />
    </Card>
  )
}
