import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { MapPin, RotateCcw, Send, WandSparkles } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/Field'
import { Flag } from '../../components/ui/Flag'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'
import { ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney, todayIso, tripLength } from '../../lib/format'
import { emptyDraft, MAX_PLAN_DAYS, validateDraft } from './draft'
import type { PlannerDraft } from './draft'
import { CurrencySelect, FlightTimes, PacePicker, PreferencePicker } from './fields'
import { GeneratingNotice } from './GeneratingNotice'
import { categoryLabel, paceLabel } from './labels'
import { searchCities } from './queries'
import type { CityResult } from './types'
import { useGenerate } from './useGenerate'

/**
 * Guided planning: the planner asks one question at a time and fills the same
 * draft as the structured form. Fixed questions — not an AI conversation.
 */
type Step = 'destination' | 'dates' | 'people' | 'preferences' | 'keywords' | 'pace' | 'review'
const STEPS: Step[] = ['destination', 'dates', 'people', 'preferences', 'keywords', 'pace', 'review']
const QUESTION: Record<Step, MessageKey> = {
  destination: 'planner.guided.q.destination',
  dates: 'planner.guided.q.dates',
  people: 'planner.guided.q.people',
  preferences: 'planner.guided.q.preferences',
  keywords: 'planner.guided.q.keywords',
  pace: 'planner.guided.q.pace',
  review: 'planner.guided.q.review',
}
const LABEL: Record<Exclude<Step, 'review'>, MessageKey> = {
  destination: 'planner.guided.label.destination',
  dates: 'planner.guided.label.dates',
  people: 'planner.guided.label.people',
  preferences: 'planner.guided.label.preferences',
  keywords: 'planner.guided.label.keywords',
  pace: 'planner.guided.label.pace',
}

function Bubble({ from, children }: { from: 'bot' | 'user'; children: ReactNode }) {
  return (
    <div className={cn('flex', from === 'user' ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[92%] rounded-2xl px-4 py-3 text-sm',
          from === 'bot' ? 'border border-line bg-surface text-ink shadow-card' : 'bg-sage-500 text-white',
        )}
      >
        {children}
      </div>
    </div>
  )
}

export function GuidedPlanner() {
  const { t, lang } = useI18n()
  const [draft, setDraft] = useState<PlannerDraft>(emptyDraft)
  const [step, setStep] = useState<Step>('destination')
  const [text, setText] = useState('')
  const [results, setResults] = useState<CityResult[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const gen = useGenerate()
  const end = useRef<HTMLDivElement>(null)
  const errors = validateDraft(draft)
  const set = <K extends keyof PlannerDraft>(k: K, v: PlannerDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const idx = STEPS.indexOf(step)
  const next = () => {
    setMsg(null)
    setStep(STEPS[idx + 1])
  }

  // Follows the conversation once it moves on — not when the page opens (it used to land at the bottom).
  const moved = useRef(false)
  useEffect(() => {
    if (!moved.current) {
      moved.current = true
      return
    }
    end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [step, results])

  async function send() {
    const v = text.trim()
    if (step === 'destination') {
      if (v.length < 2) return setMsg(t('planner.dest.tooShort'))
      setBusy(true)
      setMsg(null)
      try {
        setResults(await searchCities(v, lang))
      } catch (e) {
        setMsg(e instanceof ApiError && e.status === 0 ? e.message : t('planner.dest.searchFailed'))
      } finally {
        setBusy(false)
      }
    } else if (step === 'keywords') {
      set('keywords', v)
      setText('')
      next()
    }
  }

  function restart() {
    setDraft(emptyDraft())
    setStep('destination')
    setResults(null)
    setText('')
    setMsg(null)
  }

  const answers: Record<Step, string> = {
    destination: draft.destination ? draft.destination.displayName : '',
    dates:
      draft.startDate && draft.endDate
        ? `${formatDate(draft.startDate, lang)} – ${formatDate(draft.endDate, lang)} · ${t('planner.form.days', { n: tripLength(draft.startDate, draft.endDate) })}`
        : '',
    people: [t('planner.guided.peopleAnswer', { n: draft.travellers }), draft.budget ? formatMoney(Number(draft.budget), draft.currency, lang) : t('planner.guided.noBudget')].join(' · '),
    preferences: draft.preferences.length ? draft.preferences.map((c) => t(categoryLabel[c])).join('、') : t('planner.guided.anything'),
    keywords: draft.keywords.trim() || t('planner.guided.skipped'),
    pace: t(paceLabel[draft.pace]),
    review: '',
  }

  const question = (s: Step) => t(QUESTION[s])

  function currentControls(): ReactNode {
    switch (step) {
      case 'destination':
        return (
          results && (
            <div className="mt-3 space-y-1.5">
              {results.length === 0 && <p className="text-xs text-ink-soft">{t('planner.dest.none')}</p>}
              {results.slice(0, 6).map((r) => (
                <button
                  key={`${r.osmUrl}-${r.wikidataId}`}
                  type="button"
                  onClick={() => {
                    set('destination', r)
                    setResults(null)
                    setText('')
                    next()
                  }}
                  className="flex w-full items-start gap-2 rounded-xl border border-line px-3 py-2 text-left hover:border-sage-300 hover:bg-sage-100/60"
                >
                  {r.countryCode ? <Flag code={r.countryCode} className="mt-0.5" /> : <MapPin className="mt-0.5 size-4" aria-hidden />}
                  <span className="min-w-0">
                    <span className="block text-sm font-bold">{r.name}</span>
                    <span className="block truncate text-xs text-ink-soft">{r.displayName}</span>
                  </span>
                </button>
              ))}
              <p className="text-xs text-muted">{t('planner.dest.osm')}</p>
            </div>
          )
        )
      case 'dates': {
        const bad = errors.startDate || errors.endDate
        return (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <TextField type="date" label={t('trip.form.start')} value={draft.startDate} min={todayIso()} onChange={(e) => set('startDate', e.target.value)} />
            <TextField type="date" label={t('trip.form.end')} value={draft.endDate} min={draft.startDate || todayIso()} onChange={(e) => set('endDate', e.target.value)} />
            <div className="sm:col-span-2">
              <FlightTimes arriveAt={draft.arriveAt} leaveAt={draft.leaveAt} edgeFull={draft.edgeFull} onChange={(p) => setDraft((d) => ({ ...d, ...p }))} />
            </div>
            <div className="sm:col-span-2">
              <Button size="sm" disabled={Boolean(bad)} onClick={next}>
                {t('planner.guided.ok')}
              </Button>
              {errors.endDate && draft.endDate && <span className="ml-2 text-xs text-danger">{t(errors.endDate, { n: MAX_PLAN_DAYS })}</span>}
            </div>
          </div>
        )
      }
      case 'people':
        return (
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <TextField type="number" min={1} max={100} label={t('trip.form.travellers')} value={draft.travellers} onChange={(e) => set('travellers', e.target.value)} />
            <TextField type="number" min={0} label={t('trip.form.budget')} value={draft.budget} placeholder={t('form.optional')} onChange={(e) => set('budget', e.target.value)} />
            <CurrencySelect label={t('trip.form.currency')} value={draft.currency} onChange={(v) => set('currency', v)} />
            <div className="sm:col-span-3">
              <Button size="sm" disabled={Boolean(errors.travellers || errors.budget)} onClick={next}>
                {t('planner.guided.ok')}
              </Button>
            </div>
          </div>
        )
      case 'preferences':
        return (
          <div className="mt-3 space-y-3">
            <PreferencePicker value={draft.preferences} onChange={(v) => set('preferences', v)} />
            <Button size="sm" onClick={next}>
              {draft.preferences.length ? t('planner.guided.ok') : t('planner.guided.anythingButton')}
            </Button>
          </div>
        )
      case 'keywords':
        return (
          <div className="mt-3">
            <Button size="sm" variant="secondary" onClick={() => {
                set('keywords', '')
                next()
              }}>
              {t('planner.guided.skip')}
            </Button>
          </div>
        )
      case 'pace':
        return (
          <div className="mt-3">
            <PacePicker
              value={draft.pace}
              onChange={(v) => {
                set('pace', v)
                next()
              }}
            />
          </div>
        )
      case 'review':
        return (
          <div className="mt-3 space-y-3">
            <ul className="space-y-1 text-xs text-ink-soft">
              {(['destination', 'dates', 'people', 'preferences', 'keywords', 'pace'] as const).map((s) => (
                <li key={s}>
                  <span className="font-bold text-ink">{t(LABEL[s])}：</span>
                  {answers[s]}
                </li>
              ))}
            </ul>
            {gen.error && (
              <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">
                {gen.error}
              </p>
            )}
            <Button icon={<WandSparkles className="size-4" />} onClick={() => gen.generate(draft)}>
              {t('planner.form.generate')}
            </Button>
          </div>
        )
    }
  }

  if (gen.pending) return <GeneratingNotice destination={draft.destination?.name ?? ''} />

  const textStep = step === 'destination' || step === 'keywords'

  return (
    <div>
      <p className="mb-3 text-xs text-ink-soft">{t('planner.guided.intro')}</p>
      <div className="max-h-[560px] space-y-3 overflow-y-auto pr-1">
        {STEPS.slice(0, idx).map((s) => (
          <div key={s} className="space-y-2">
            <Bubble from="bot">{question(s)}</Bubble>
            <Bubble from="user">{answers[s]}</Bubble>
          </div>
        ))}
        <Bubble from="bot">
          {question(step)}
          {currentControls()}
        </Bubble>
        {msg && <p className="text-xs text-danger" role="alert">{msg}</p>}
        <div ref={end} />
      </div>
      <div className="mt-4 flex gap-2">
        <input
          className="field-control flex-1 !rounded-full"
          value={text}
          disabled={!textStep}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void send()
            }
          }}
          placeholder={step === 'destination' ? t('planner.guided.placeholder.destination') : step === 'keywords' ? t('planner.form.keywordsPlaceholder') : t('planner.guided.placeholder.controls')}
          aria-label={t('planner.guided.inputLabel')}
        />
        <Button icon={<Send className="size-4" />} loading={busy} disabled={!textStep} onClick={() => void send()} className="!rounded-full">
          {t('planner.guided.send')}
        </Button>
      </div>
      <div className="mt-3">
        <Button variant="ghost" size="sm" icon={<RotateCcw className="size-3.5" />} onClick={restart}>
          {t('planner.guided.restart')}
        </Button>
      </div>
    </div>
  )
}
