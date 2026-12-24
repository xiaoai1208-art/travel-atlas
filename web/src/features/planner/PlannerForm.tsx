import { useState } from 'react'
import type { FormEvent } from 'react'
import { WandSparkles } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/Field'
import { useI18n } from '../../i18n/I18nProvider'
import { focusFirstError } from '../../lib/focusError'
import { todayIso, tripLength } from '../../lib/format'
import { DestinationPicker } from './DestinationPicker'
import { emptyDraft, validateDraft } from './draft'
import type { PlannerDraft } from './draft'
import { CurrencySelect, FieldGroup, FlightTimes, PacePicker, PreferencePicker } from './fields'
import { GeneratingNotice } from './GeneratingNotice'
import { useGenerate } from './useGenerate'

export function PlannerForm() {
  const { t } = useI18n()
  const [draft, setDraft] = useState<PlannerDraft>(emptyDraft)
  const [submitted, setSubmitted] = useState(false)
  const gen = useGenerate()
  const errors = validateDraft(draft)
  const show = (k: keyof typeof errors) => (submitted && errors[k] ? t(errors[k]!) : undefined)
  const set = <K extends keyof PlannerDraft>(k: K, v: PlannerDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const days = draft.startDate && draft.endDate && draft.endDate >= draft.startDate ? tripLength(draft.startDate, draft.endDate) : null

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (Object.values(errors).some(Boolean)) focusFirstError(e.currentTarget as HTMLElement)
    gen.generate(draft)
  }

  if (gen.pending) return <GeneratingNotice destination={draft.destination?.name ?? ''} />

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FieldGroup label={t('planner.dest.label')}>
        <DestinationPicker value={draft.destination} onChange={(d) => set('destination', d)} error={show('destination')} />
      </FieldGroup>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField type="date" label={t('trip.form.start')} value={draft.startDate} min={todayIso()} onChange={(e) => set('startDate', e.target.value)} error={show('startDate')} />
        <TextField
          type="date"
          label={t('trip.form.end')}
          value={draft.endDate}
          min={draft.startDate || todayIso()}
          onChange={(e) => set('endDate', e.target.value)}
          error={show('endDate')}
          hint={days ? t('planner.form.days', { n: days }) : undefined}
        />
        <TextField type="number" min={1} max={100} label={t('trip.form.travellers')} value={draft.travellers} onChange={(e) => set('travellers', e.target.value)} error={show('travellers')} />
      </div>
      <FlightTimes arriveAt={draft.arriveAt} leaveAt={draft.leaveAt} edgeFull={draft.edgeFull} onChange={(p) => setDraft((d) => ({ ...d, ...p }))} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField type="number" min={0} step="0.01" label={t('trip.form.budget')} value={draft.budget} onChange={(e) => set('budget', e.target.value)} error={show('budget')} placeholder={t('form.optional')} />
        <CurrencySelect label={t('trip.form.currency')} value={draft.currency} onChange={(v) => set('currency', v)} />
      </div>
      <FieldGroup label={t('planner.form.preferences')} hint={t('planner.form.preferencesHint')}>
        <PreferencePicker value={draft.preferences} onChange={(v) => set('preferences', v)} />
      </FieldGroup>
      <TextField
        label={t('planner.form.keywords')}
        value={draft.keywords}
        onChange={(e) => set('keywords', e.target.value)}
        placeholder={t('planner.form.keywordsPlaceholder')}
        hint={t('planner.form.keywordsHint')}
      />
      <FieldGroup label={t('planner.form.pace')}>
        <PacePicker value={draft.pace} onChange={(v) => set('pace', v)} />
      </FieldGroup>
      {gen.error && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {gen.error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" icon={<WandSparkles className="size-4" />}>
          {t('planner.form.generate')}
        </Button>
        <span className="text-xs text-ink-soft">{t('planner.form.generateHint')}</span>
      </div>
    </form>
  )
}
