import { useState } from 'react'
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field'
import { useAutosave } from '../../hooks/useAutosave'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'
import { patchActivity } from './queries'
import { SaveIndicator } from './SaveIndicator'
import { transportModes } from './types'
import type { Activity, ActivityInput, TransportMode } from './types'

/** Form state uses strings so half-typed numbers don't jump around. */
export type ActivityDraft = {
  startTime: string
  title: string
  placeName: string
  address: string
  description: string
  lat: string
  lng: string
  durationMin: string
  transportMode: TransportMode | ''
  cost: string
  notes: string
  sourceUrl: string
  /** Stays: number of nights ("" = not given). */
  nights: string
}

export const emptyDraft: ActivityDraft = {
  startTime: '',
  title: '',
  placeName: '',
  address: '',
  description: '',
  lat: '',
  lng: '',
  durationMin: '',
  transportMode: '',
  cost: '',
  notes: '',
  sourceUrl: '',
  nights: '',
}

export function draftFromActivity(a: Activity): ActivityDraft {
  return {
    startTime: a.startTime ?? '',
    title: a.title,
    placeName: a.placeName ?? '',
    address: a.address ?? '',
    description: a.description,
    lat: a.latlng ? String(a.latlng[0]) : '',
    lng: a.latlng ? String(a.latlng[1]) : '',
    durationMin: a.durationMin !== null ? String(a.durationMin) : '',
    transportMode: a.transportMode ?? '',
    cost: a.cost !== null ? String(a.cost) : '',
    notes: a.notes,
    sourceUrl: a.sourceUrl ?? '',
    nights: a.nights !== null && a.nights !== undefined ? String(a.nights) : '',
  }
}

export function draftErrors(d: ActivityDraft): Partial<Record<keyof ActivityDraft, MessageKey>> {
  const e: Partial<Record<keyof ActivityDraft, MessageKey>> = {}
  if (!d.title.trim()) e.title = 'form.required'
  const lat = d.lat.trim(), lng = d.lng.trim()
  if ((lat && !lng) || (!lat && lng)) e.lat = 'activity.form.coordsPair'
  if (lat && (!Number.isFinite(+lat) || +lat < -90 || +lat > 90)) e.lat = 'activity.form.latRange'
  if (lng && (!Number.isFinite(+lng) || +lng < -180 || +lng > 180)) e.lng = 'activity.form.lngRange'
  if (d.durationMin.trim() && (!Number.isInteger(+d.durationMin) || +d.durationMin < 1 || +d.durationMin > 1440)) e.durationMin = 'activity.form.durationRange'
  if (d.cost.trim() && (!Number.isFinite(+d.cost) || +d.cost < 0)) e.cost = 'form.nonNegative'
  if (d.sourceUrl.trim() && !/^https?:\/\/\S+$/.test(d.sourceUrl.trim())) e.sourceUrl = 'activity.form.url'
  if (d.nights.trim() && (!Number.isInteger(+d.nights) || +d.nights < 1 || +d.nights > 60)) e.nights = 'activity.form.nightsRange'
  return e
}

export function inputFromDraft(d: ActivityDraft, currency: string): ActivityInput {
  const lat = d.lat.trim(), lng = d.lng.trim()
  return {
    startTime: d.startTime || null,
    title: d.title.trim(),
    placeName: d.placeName.trim() || null,
    address: d.address.trim() || null,
    description: d.description,
    latlng: lat && lng ? [Number(lat), Number(lng)] : null,
    durationMin: d.durationMin.trim() ? Number(d.durationMin) : null,
    durationProvenance: 'user',
    transportMode: d.transportMode || null,
    cost: d.cost.trim() ? Number(d.cost) : null,
    costCurrency: d.cost.trim() ? currency : null,
    costProvenance: 'user',
    notes: d.notes,
    sourceUrl: d.sourceUrl.trim() || null,
    ...(isStayTitle(d.title) ? { nights: d.nights.trim() ? Number(d.nights) : null } : {}),
  }
}

const isStayTitle = (title: string) => title.startsWith('住宿：') || title.startsWith('Stay:')

export const transportLabel: Record<TransportMode, MessageKey> = {
  walk: 'transport.walk',
  transit: 'transport.transit',
  drive: 'transport.drive',
  taxi: 'transport.taxi',
  bike: 'transport.bike',
  flight: 'transport.flight',
  other: 'transport.other',
}

/** All activity fields. Used for both "add" and "edit". */
export function ActivityFields({
  draft,
  onChange,
  showErrors,
  currency,
}: {
  draft: ActivityDraft
  onChange: (d: ActivityDraft) => void
  showErrors: boolean
  currency: string
}) {
  const { t } = useI18n()
  const errors = draftErrors(draft)
  const err = (k: keyof ActivityDraft) => (showErrors && errors[k] ? t(errors[k]!) : undefined)
  const set = (k: keyof ActivityDraft) => (e: { target: { value: string } }) => onChange({ ...draft, [k]: e.target.value })
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField label={t('activity.form.title')} value={draft.title} onChange={set('title')} error={err('title')} />
      <TextField type="time" label={t('activity.form.time')} value={draft.startTime} onChange={set('startTime')} />
      <TextField label={t('activity.form.place')} value={draft.placeName} onChange={set('placeName')} />
      <TextField label={t('activity.form.address')} value={draft.address} onChange={set('address')} />
      <TextField inputMode="decimal" label={t('activity.form.lat')} value={draft.lat} onChange={set('lat')} error={err('lat')} placeholder="35.7148" />
      <TextField inputMode="decimal" label={t('activity.form.lng')} value={draft.lng} onChange={set('lng')} error={err('lng')} placeholder="139.7967" />
      {isStayTitle(draft.title) ? (
        <TextField type="number" min={1} max={60} label={t('activity.form.nights')} hint={t('activity.form.nightsHint')} value={draft.nights} onChange={set('nights')} error={err('nights')} />
      ) : (
        <TextField type="number" min={1} max={1440} label={t('activity.form.duration')} value={draft.durationMin} onChange={set('durationMin')} error={err('durationMin')} />
      )}
      <SelectField label={t('activity.form.transport')} value={draft.transportMode} onChange={set('transportMode')}>
        <option value="">{t('form.notSet')}</option>
        {transportModes.map((m) => (
          <option key={m} value={m}>
            {t(transportLabel[m])}
          </option>
        ))}
      </SelectField>
      <TextField type="number" min={0} step="0.01" label={t('activity.form.cost', { currency })} value={draft.cost} onChange={set('cost')} error={err('cost')} />
      <TextField type="url" label={t('activity.form.sourceUrl')} value={draft.sourceUrl} onChange={set('sourceUrl')} error={err('sourceUrl')} placeholder="https://" />
      <TextAreaField label={t('activity.form.description')} value={draft.description} onChange={set('description')} wrapperClassName="sm:col-span-2" className="min-h-16" />
      <TextAreaField label={t('activity.form.notes')} value={draft.notes} onChange={set('notes')} wrapperClassName="sm:col-span-2" className="min-h-16" />
    </div>
  )
}

/** Inline editor that saves automatically while typing. */
export function ActivityEditor({ tripId, activity, currency, onSaved }: { tripId: string; activity: Activity; currency: string; onSaved: () => void }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(() => draftFromActivity(activity))
  const status = useAutosave(
    draft,
    async (d) => {
      await patchActivity(tripId, activity.id, inputFromDraft(d, activity.costCurrency ?? currency))
      onSaved()
    },
    { isValid: (d) => Object.keys(draftErrors(d)).length === 0 },
  )
  return (
    <div className="mt-3 rounded-xl border border-line bg-page p-3">
      <div className="mb-2 flex justify-end">
        <SaveIndicator status={status} />
      </div>
      {/* What the app wrote (hours, phone, travel time) is shown, not edited: notes are the traveller's own. */}
      {activity.info && (
        <div className="mb-3 rounded-lg bg-sage-50 px-3 py-2 text-[11px] leading-relaxed whitespace-pre-line text-ink-soft">
          <span className="font-bold text-forest-700">{t('activity.info')}：</span>
          {activity.info}
        </div>
      )}
      <ActivityFields draft={draft} onChange={setDraft} showErrors currency={activity.costCurrency ?? currency} />
    </div>
  )
}
