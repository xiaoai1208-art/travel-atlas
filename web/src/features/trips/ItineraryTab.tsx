import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Clock, ExternalLink, ListOrdered, MapPin, Pencil, Plus, Sunset, Trash2, TriangleAlert, X } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { SelectField, TextAreaField } from '../../components/ui/Field'
import { useAutosave } from '../../hooks/useAutosave'
import { DayJump, useDayInView } from '../../components/ui/DayJump'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney } from '../../lib/format'
import { api } from '../../lib/api'
import { ActivityEditor, ActivityFields, draftErrors, emptyDraft, inputFromDraft, transportLabel } from './ActivityEditor'
import type { ActivityDraft } from './ActivityEditor'
import { patchActivity, patchDayNotes, patchTripNotes, useAddActivity, useDeleteActivity, useMoveActivity } from './queries'
import { SaveIndicator } from './SaveIndicator'
import type { Activity, TripDay, TripDetail } from './types'
import { activityKind } from './activityKind'
import { useActivityLocalizer } from './useLocalized'
import { useClimate } from '../guides/queries'
import { dayIssues, hhmm, retimeDay, sunTimes, toMin } from './timing'
import { countryParam } from './countries'

/** YYYY-MM-DD plus n days. */
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function dayLabel(day: Pick<TripDay, 'dayIndex' | 'date'>, lang: 'zh' | 'en', t: ReturnType<typeof useI18n>['t']) {
  return `${t('trip.dayN', { n: day.dayIndex + 1 })} · ${formatDate(day.date, lang, { month: 'long', day: 'numeric', weekday: 'short' })}`
}

/** Display name of a data source ("wikidata" → "Wikidata"). */
export function sourceName(provider: string): string {
  const known: Record<string, string> = { wikidata: 'Wikidata', geoapify: 'OpenStreetMap', nominatim: 'OpenStreetMap', openmeteo: 'Open-Meteo' }
  return known[provider] ?? provider
}

function ActivityRow({ trip, day, activity, index }: { trip: TripDetail; day: TripDay; activity: Activity; index: number }) {
  const { t, lang } = useI18n()
  const qc = useQueryClient()
  const move = useMoveActivity(trip.id)
  const del = useDeleteActivity(trip.id)
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const count = day.activities.length
  const loc = useActivityLocalizer(trip.days, countryParam(trip))

  const meta = [
    // "步行前往 · 停留 45 分钟", not "步行 · 45 分钟" (which reads like a 45-minute walk).
    activity.transportMode && activityKind(activity) !== 'transfer' ? t('activity.getThere', { mode: t(transportLabel[activity.transportMode]) }) : null,
    activity.transportMode && activityKind(activity) === 'transfer' ? t(transportLabel[activity.transportMode]) : null,
    activityKind(activity) === 'stay' && activity.nights
      ? t('activity.nightsOut', { n: activity.nights, date: formatDate(addDays(day.date, activity.nights), lang, { month: 'short', day: 'numeric' }) })
      : null,
    activity.durationMin && activityKind(activity) !== 'stay' ? t(activityKind(activity) === 'transfer' ? 'activity.minutes' : 'activity.stayFor', { n: activity.durationMin }) : null,
    activity.cost !== null ? formatMoney(activity.cost, activity.costCurrency ?? trip.currency, lang) : null,
  ].filter(Boolean)

  return (
    <li className="rounded-card border border-line bg-surface p-4 shadow-card">
      {/* On phones the four buttons get their own row, so the text keeps the full width. */}
      <div className="flex flex-wrap gap-x-4 gap-y-2 sm:flex-nowrap">
        <div className="w-12 shrink-0 pt-0.5 text-sm font-bold text-ink">{activity.startTime ?? <span className="text-muted">--:--</span>}</div>
        <div className="min-w-0 flex-1">
          <div className="font-bold text-ink">{loc.title(activity)}</div>
          {activity.movedFrom !== null && activity.movedFrom !== undefined && (
            <div className="mt-0.5 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-warning">{t('activity.parked', { n: activity.movedFrom + 1 })}</div>
          )}
          {meta.length > 0 && <div className="mt-0.5 text-xs text-ink-soft">{meta.join(' · ')}</div>}
          {(activity.placeName || activity.address) && (
            <div className="mt-0.5 flex items-start gap-1 text-xs text-ink-soft">
              <MapPin className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span>{[loc.placeName(activity), activity.address].filter(Boolean).join(' · ')}</span>
            </div>
          )}
          {activity.description && <p className="mt-1 text-xs whitespace-pre-line text-ink-soft">{activity.description}</p>}
          {activity.info && <p className="mt-1 text-xs whitespace-pre-line text-muted">{loc.info(activity)}</p>}
          {activity.notes && <p className="mt-1 text-xs whitespace-pre-line text-ink">{loc.notes(activity.notes)}</p>}
          {/* Where it came from: a quiet link when there is a page; "estimated" etc. are said once above the days. */}
          {activity.sourceProvider && activity.sourceProvider !== 'planner' && activity.sourceUrl && (
            <a
              href={activity.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-xs text-ink-soft underline-offset-2 hover:text-ink hover:underline"
              title={t('activity.sourceTitle')}
            >
              {t('activity.sourceFrom', { source: sourceName(activity.sourceProvider) })} <ExternalLink className="size-3" aria-hidden />
            </a>
          )}
        </div>
        <div className="flex w-full shrink-0 flex-wrap items-start justify-end gap-1.5 sm:w-auto">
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
        message={t('activity.deleteMessage', { name: loc.title(activity) })}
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
        <label htmlFor={`daynotes-${day.id}`} className="text-xs font-bold text-ink-soft">
          {t('trip.dayNotes')}
        </label>
        <SaveIndicator status={status} />
      </div>
      <textarea id={`daynotes-${day.id}`} value={notes} onChange={(e) => setNotes(e.target.value)} className="field-control min-h-12 resize-y text-xs" placeholder={t('trip.dayNotesPlaceholder')} />
    </div>
  )
}

/**
 * Where the day is spent: the middle of its located activities. A day without any (e.g. a travel day)
 * takes the next day's place — where the traveller is heading — else the previous day's, else the trip's.
 */
export function dayCentre(day: TripDay, trip: Pick<TripDetail, 'latlng' | 'days'>): [number, number] | null {
  const centreOf = (d: TripDay): [number, number] | null => {
    const pts = d.activities.flatMap((a) => (a.latlng ? [a.latlng] : []))
    return pts.length ? [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length] : null
  }
  const own = centreOf(day)
  if (own) return own
  const i = trip.days.findIndex((d) => d.id === day.id)
  for (let k = i + 1; k < trip.days.length; k++) {
    const c = centreOf(trip.days[k]!)
    if (c) return c
  }
  for (let k = i - 1; k >= 0; k--) {
    const c = centreOf(trip.days[k]!)
    if (c) return c
  }
  return trip.latlng
}

/** Out-of-order or overlapping times, untimed stops, late finishes and outdoor stops after dark — with a fix. */
function DayTiming({ trip, day, daylight }: { trip: TripDetail; day: TripDay; daylight: { rise: number; set: number } | null }) {
  const { t, lang } = useI18n()
  const qc = useQueryClient()
  const loc = useActivityLocalizer(trip.days, countryParam(trip))
  const [busy, setBusy] = useState(false)
  const [sorting, setSorting] = useState(false)
  const issues = dayIssues(day.activities, daylight)
  const changes = retimeDay(day.activities)
  const late = issues.endsAt !== null && issues.endsAt > 22 * 60
  const lines: string[] = []
  if (issues.outOfOrder) lines.push(t('trip.timing.outOfOrder'))
  if (issues.overlaps) lines.push(t('trip.timing.overlaps', { n: issues.overlaps }))
  if (issues.untimed) lines.push(t('trip.timing.untimed', { n: issues.untimed }))
  if (late) lines.push(t('trip.timing.late', { time: hhmm(issues.endsAt!) }))
  if (issues.afterLeaving.length) lines.push(t('trip.timing.afterLeaving', { names: issues.afterLeaving.map((a) => loc.title(a)).join(lang === 'zh' ? '、' : ', ') }))
  if (issues.inDark.length && daylight)
    lines.push(
      t('trip.timing.inDark', { rise: hhmm(daylight.rise), set: hhmm(daylight.set), names: issues.inDark.map((a) => loc.title(a)).join(lang === 'zh' ? '、' : ', ') }),
    )
  if (!lines.length) return null
  const fixable = changes.size > 0 && (issues.outOfOrder || issues.overlaps > 0 || issues.untimed > 0)
  return (
    <div className="mb-2.5 rounded-xl bg-amber-50 px-3 py-2 text-xs text-warning">
      <ul className="space-y-0.5">
        {lines.map((l) => (
          <li key={l} className="flex items-start gap-1.5">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {l}
          </li>
        ))}
      </ul>
      {fixable && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-2"
          icon={<ListOrdered className="size-3.5" />}
          loading={busy}
          onClick={async () => {
            setBusy(true)
            try {
              for (const [id, startTime] of changes) await patchActivity(trip.id, id, { startTime })
            } finally {
              setBusy(false)
              await qc.invalidateQueries({ queryKey: ['trip', trip.id] })
            }
          }}
        >
          {t('trip.timing.retime', { n: changes.size })}
        </Button>
      )}
      {issues.outOfOrder && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-2 ml-2"
          loading={sorting}
          onClick={async () => {
            setSorting(true)
            try {
              const trip2 = await api<{ trip: TripDetail }>(`/trips/${trip.id}/days/${day.id}/sort-by-time`, { method: 'POST' }).then((r) => r.trip)
              qc.setQueryData(['trip', trip.id], trip2)
            } finally {
              setSorting(false)
              await qc.invalidateQueries({ queryKey: ['trip', trip.id] })
            }
          }}
        >
          {t('trip.timing.sortByTime')}
        </Button>
      )}
      {fixable && <p className="mt-1 text-xs text-ink-soft">{issues.outOfOrder ? t('trip.timing.chooseFix') : t('trip.timing.retimeHint')}</p>}
    </div>
  )
}

function DaySection({ trip, day }: { trip: TripDetail; day: TripDay }) {
  const { t, lang } = useI18n()
  const [showNotes, setShowNotes] = useState(!!day.notes)
  const total = day.activities.reduce((s, a) => s + (a.cost !== null && (a.costCurrency ?? trip.currency) === trip.currency ? a.cost : 0), 0)
  const climate = useClimate(trip.latlng)
  const centre = dayCentre(day, trip)
  const sun = climate.data?.timezone && centre ? sunTimes(day.date, centre, climate.data.timezone) : null
  const daylight = sun && typeof sun === 'object' ? { rise: toMin(sun.rise)!, set: toMin(sun.set)! } : null
  return (
    <section id={`trip-day-${day.dayIndex}`} className="scroll-mt-32 border-l-2 border-sage-300 pl-4" aria-labelledby={`day-${day.id}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 id={`day-${day.id}`} className="text-[15px] font-medium text-ink">
          {dayLabel(day, lang, t)}
        </h3>
        <div className="flex flex-wrap items-center gap-3 text-xs text-ink-soft">
          {sun && (
            <span className="inline-flex items-center gap-1" title={t('planner.plan.sunSource')}>
              <Sunset className="size-3.5 text-sage-500" aria-hidden />
              {sun === 'polar_night' ? t('planner.plan.polarNight') : sun === 'midnight_sun' ? t('planner.plan.midnightSun') : t('planner.plan.sun', { rise: sun.rise, set: sun.set })}
            </span>
          )}
          {total > 0 && <span>{t('trip.dayCost', { amount: formatMoney(total, trip.currency, lang) })}</span>}
          {!showNotes && (
            <button type="button" className="font-bold text-ink-soft hover:text-ink" onClick={() => setShowNotes(true)}>
              + {t('trip.dayNotes')}
            </button>
          )}
        </div>
      </div>
      <DayTiming trip={trip} day={day} daylight={daylight} />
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
  const { t, lang } = useI18n()
  const totalActivities = trip.days.reduce((s, d) => s + d.activities.length, 0)
  const active = useDayInView(trip.days.length, 'trip-day-')
  return (
    <div className="space-y-5">
      <DayJump
        prefix="trip-day-"
        active={active}
        label={t('planner.plan.dayNav')}
        labels={trip.days.map((d) => `${t('trip.dayN', { n: d.dayIndex + 1 })} · ${formatDate(d.date, lang, { month: 'numeric', day: 'numeric' })}`)}
      />
      <Card className="p-5">
        <CardTitle icon={<Clock />}>{t('trip.tab.itinerary')}</CardTitle>
        <p className={cn('mb-4 text-xs text-ink-soft')}>
          {t('trip.itineraryHint', { n: totalActivities })} {t('trip.provenanceOnce')}
        </p>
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
