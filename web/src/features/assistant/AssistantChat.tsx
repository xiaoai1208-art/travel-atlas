import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { Link } from 'react-router'
import { Bot, CalendarDays, CloudRain, MapPin, MessageSquarePlus, Send, Sparkles, Thermometer, Trash2 } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { Flag } from '../../components/ui/Flag'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { formatCompact, formatDate } from '../../lib/format'
import { ApiError } from '../../lib/api'
import { useConversation, useConversations, useCreateConversation, useDeleteConversation, useSendMessage } from './queries'
import type { Card, ChatMessage, Conversation } from './types'
import { CheckCard, PlacesCard } from './TripCheckCards'
import { FestiveBox, FestiveInput } from './FestiveDecor'
import { PlanningProgress, useProgress, useSeconds } from './PlanningProgress'
import { snowmanCue } from './SnowPlay'

const STORE_KEY = 'travel-atlas.assistant.conversation'

function readStored(): string | null {
  try {
    return localStorage.getItem(STORE_KEY)
  } catch {
    return null
  }
}
function writeStored(id: string | null) {
  try {
    if (id) localStorage.setItem(STORE_KEY, id)
    else localStorage.removeItem(STORE_KEY)
  } catch {
    // storage unavailable — the conversation simply is not remembered
  }
}

/** Plain text with paragraphs; strips Markdown bold markers the model sometimes adds. */
function Text({ text }: { text: string }) {
  return (
    <div className="space-y-2 whitespace-pre-line">
      {text
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .split(/\n{2,}/)
        .map((p, i) => (
          <p key={i}>{p}</p>
        ))}
    </div>
  )
}

function CitiesCard({ card, onPick, disabled }: { card: Extract<Card, { type: 'cities' }>; onPick: (name: string) => void; disabled: boolean }) {
  const { t, lang } = useI18n()
  return (
    <div className="mt-3 space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        {card.cities.slice(0, 6).map((c) => (
          <button
            key={c.wikidataId ?? c.name}
            type="button"
            disabled={disabled}
            onClick={() => onPick(c.name)}
            className={cn(
              'rounded-xl border bg-surface p-3 text-left transition-colors hover:border-sage-300 hover:bg-sage-100/50 disabled:opacity-60',
              c.reason ? 'border-sage-300' : 'border-line',
            )}
          >
            <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
              {c.countryCode ? <Flag code={c.countryCode} /> : <MapPin className="size-3.5" aria-hidden />}
              {c.name}
              {c.reason && <Sparkles className="size-3.5 text-sage-500" aria-label={t('assistant.recommended')} />}
            </div>
            {c.climate && (
              <div className="mt-1 flex items-center gap-1 text-xs text-ink-soft">
                <Thermometer className="size-3" aria-hidden />
                {t('assistant.climate', { max: Math.round(c.climate.avgMaxC), min: Math.round(c.climate.avgMinC), wet: Math.round(c.climate.wetDayShare * 100), years: c.climate.years.join('/') })}
              </div>
            )}
            {c.population !== null && <div className="text-xs text-muted">{t('assistant.population', { n: formatCompact(c.population, lang) })}</div>}
            {c.reason && <p className="mt-1 text-xs text-ink">{c.reason}</p>}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">{t('assistant.citiesSource')}</p>
    </div>
  )
}

function PlanCard({ card }: { card: Extract<Card, { type: 'plan' }> }) {
  const { t, lang } = useI18n()
  return (
    <div className="mt-3 rounded-xl border border-sage-300 bg-surface p-3">
      <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
        <CalendarDays className="size-4 text-sage-500" aria-hidden /> {card.title}
      </div>
      <ol className="mt-2 space-y-1.5">
        {card.days.map((d, i) => (
          <li key={d.date} className="text-xs">
            <span className="font-bold text-ink">
              {t('planner.day', { n: i + 1 })} · {formatDate(d.date, lang, { month: 'short', day: 'numeric', weekday: 'short' })}
              {d.city && ` · ${d.city}`}
            </span>
            {d.rainy && <CloudRain className="ml-1 inline size-3.5 text-sky-700" aria-label={t('planner.plan.rainyDay')} />}
            {d.transfer && (
              <div className="text-xs font-bold text-forest-700">
                {d.transfer.mode === 'flight'
                  ? t(d.transfer.rail ? 'assistant.transferFlightRail' : 'assistant.transferFlight', { from: d.transfer.from, to: d.transfer.to, km: d.transfer.km })
                  : d.transfer.mode === 'train'
                    ? t('assistant.transferTrain', { from: d.transfer.from, to: d.transfer.to })
                    : t('assistant.transferDrive', { from: d.transfer.from, to: d.transfer.to, h: Math.round(d.transfer.minutes / 6) / 10 })}
              </div>
            )}
            {/* A day without places says what the day is: the flight, the move to the next city, or free time. */}
            <div className="text-ink-soft">
              {d.flight
                ? t(d.flight === 'out' ? 'assistant.flightOutDay' : 'assistant.flightHomeDay')
                : d.places.length
                  ? d.places.join(' → ')
                  : d.transfer
                    ? t('assistant.moveDay', { to: d.transfer.to })
                    : d.extras?.length
                      ? t('assistant.extrasDay', { what: d.extras.join(lang === 'zh' ? '、' : ', ') })
                      : d.holiday
                        ? t('assistant.holidayDay')
                        : t('assistant.emptyDay')}
            </div>
            {d.meals.length > 0 && <div className="text-xs text-muted">{t('assistant.meals', { names: d.meals.join(lang === 'zh' ? '、' : ', ') })}</div>}
            {d.extras && d.extras.length > 0 && <div className="text-xs font-bold text-forest-700">{t('assistant.extras', { names: d.extras.join(lang === 'zh' ? '、' : ', ') })}</div>}
            {d.aurora && <div className="text-xs text-forest-700">{t('assistant.auroraEvening')}</div>}
            {d.daylight && (
              <div className="text-xs text-muted">
                {d.daylight === 'polar_night' ? t('planner.plan.polarNight') : d.daylight === 'midnight_sun' ? t('planner.plan.midnightSun') : t('assistant.daylight', { h: d.daylight.hours })}
              </div>
            )}
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Link to={`/planner/${card.planId}`} className="inline-flex h-9 items-center rounded-full bg-sage-500 px-4 text-sm font-bold text-white shadow-button hover:bg-sage-600">
          {t('assistant.openPlan')}
        </Link>
        <span className="text-xs text-muted">{t('assistant.tweakHint')}</span>
      </div>
    </div>
  )
}

function Message({ m, onPick, busy }: { m: ChatMessage; onPick: (name: string) => void; busy: boolean }) {
  const { t } = useI18n()
  const mine = m.role === 'user'
  return (
    <div className={cn('flex gap-2', mine ? 'justify-end' : 'justify-start')}>
      {!mine && (
        <div className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-sage-100 text-forest-700">
          <Bot className="size-4" aria-hidden />
        </div>
      )}
      <div
        className={cn(
          'max-w-[88%] rounded-2xl px-4 py-3 text-sm',
          mine ? 'bg-sage-500 text-white' : m.error ? 'border border-danger/30 bg-danger/5 text-ink' : 'border border-line bg-surface text-ink shadow-card',
        )}
      >
        <Text text={m.text} />
        {m.detail && (
          <details className="mt-2 text-xs text-muted">
            <summary className="cursor-pointer">{t('assistant.details')}</summary>
            <p className="mt-1 break-words font-mono">{m.detail}</p>
          </details>
        )}
        {m.cards?.map((c, i) =>
          c.type === 'cities' ? (
            <CitiesCard key={i} card={c} onPick={onPick} disabled={busy} />
          ) : c.type === 'check' ? (
            <CheckCard key={i} card={c} />
          ) : c.type === 'places' ? (
            <PlacesCard key={i} card={c} />
          ) : (
            <PlanCard key={i} card={c} />
          ),
        )}
      </div>
    </div>
  )
}

export function AssistantChat({ model, provider }: { model: string; provider: string }) {
  const { t, lang } = useI18n()
  // Arriving from a city page ("plan this with AI") starts a fresh conversation with the request pre-written.
  const prefill = (useLocation().state as { prefill?: string } | null)?.prefill ?? ''
  const [activeId, setActiveId] = useState<string | null>(() => (prefill ? null : readStored()))
  const [text, setText] = useState(prefill)
  const [pending, setPending] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const conv = useConversation(activeId)
  const list = useConversations()
  const create = useCreateConversation()
  const send = useSendMessage()
  const del = useDeleteConversation()
  const end = useRef<HTMLDivElement>(null)
  // Still answering a message sent before leaving the page: shown as thinking, the box waits.
  const serverBusy = !!conv.data?.busy && !send.isPending
  const busy = create.isPending || send.isPending || serverBusy
  const stored = conv.data?.messages ?? []
  const lastStored = stored[stored.length - 1]
  // The message is saved on the server at once, so the copy kept here is not shown twice.
  const pendingShown = pending && !(lastStored?.role === 'user' && lastStored.text === pending) ? pending : null

  // A remembered conversation that no longer exists (deleted, restored backup) is forgotten.
  useEffect(() => {
    if (conv.isError) {
      writeStored(null)
      setActiveId(null)
    }
  }, [conv.isError])

  // Only the chat list scrolls to its newest message — never the page (opening the planner used to jump to
  // the bottom of the page).
  useEffect(() => {
    const list = end.current?.parentElement
    if (list) list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' })
  }, [conv.data?.messages.length, pending])

  function choose(id: string | null) {
    writeStored(id)
    setActiveId(id)
  }

  async function submit(message: string) {
    const msg = message.trim()
    if (!msg || busy) return
    setPending(msg)
    setText('')
    snowmanCue('sent')
    try {
      let id = activeId
      if (!id) {
        const c: Conversation = await create.mutateAsync(lang)
        id = c.id
        choose(id)
      }
      await send.mutateAsync({ id, text: msg, lang })
      snowmanCue('replied')
    } catch {
      setText(msg)
      // The server may still have finished (or be finishing): look at the conversation again.
      void conv.refetch()
    } finally {
      setPending(null)
      snowmanCue('done')
    }
  }

  const messages: ChatMessage[] = conv.data?.messages ?? [{ id: 'greeting', role: 'assistant', text: t('assistant.greeting'), createdAt: '' }]

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-soft">{t('assistant.intro', { model, provider })}</p>
        <div className="flex min-w-0 max-w-full items-center gap-2">
          {list.data && list.data.length > 0 && (
            <select
              className="field-control !min-h-8 !w-auto min-w-0 max-w-48 !py-1 !text-xs"
              aria-label={t('assistant.history')}
              value={activeId ?? ''}
              disabled={busy}
              onChange={(e) => choose(e.target.value || null)}
            >
              <option value="">{t('assistant.newChat')}</option>
              {list.data.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
          <Button variant="secondary" size="sm" className="shrink-0" icon={<MessageSquarePlus className="size-3.5" />} disabled={busy} onClick={() => choose(null)}>
            {t('assistant.newChat')}
          </Button>
          {activeId && (
            <Button variant="danger" size="sm" className="shrink-0" icon={<Trash2 className="size-3.5" />} disabled={busy} onClick={() => setConfirmDelete(true)} aria-label={t('assistant.delete')}>
              <span className="sr-only">{t('assistant.delete')}</span>
            </Button>
          )}
        </div>
      </div>

      <div className="max-h-[620px] min-h-64 space-y-3 overflow-y-auto pr-1" aria-live="polite">
        {messages.map((m) => (
          <Message key={m.id} m={m} busy={busy} onPick={(name) => void submit(t('assistant.pickCity', { name }))} />
        ))}
        {pendingShown && <Message m={{ id: 'pending', role: 'user', text: pendingShown, createdAt: '' }} busy onPick={() => {}} />}
        {(pending || serverBusy) && <Thinking conversationId={send.variables?.id ?? activeId} />}
        {!pending && send.error && (
          <p className="ml-9 rounded-lg bg-amber-50 px-3 py-2 text-xs text-warning" role="alert">
            {send.error instanceof ApiError && send.error.code === 'timeout' ? t('assistant.timeout') : t('assistant.sendFailed', { message: send.error.message })}
          </p>
        )}
        {/* Room for the snow on the box (Christmas): the last line stays readable above the pile. */}
        <div ref={end} aria-hidden style={{ height: 'var(--snow-depth, 0px)' }} />
      </div>

      <FestiveInput>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void submit(text)
        }}
      >
        <FestiveBox className="flex flex-1">
        <textarea
          className="field-control min-h-11 flex-1 resize-none !rounded-2xl !py-2.5"
          rows={1}
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void submit(text)
            }
          }}
          placeholder={t('assistant.placeholder')}
          aria-label={t('assistant.inputLabel')}
        />
        </FestiveBox>
        <Button type="submit" icon={<Send className="size-4" />} loading={busy} disabled={!text.trim()} className="!rounded-full">
          {t('planner.guided.send')}
        </Button>
      </form>
      </FestiveInput>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {[t('assistant.example1'), t('assistant.example2'), t('assistant.example3')].map((ex) => (
          <button key={ex} type="button" disabled={busy} onClick={() => setText(ex)} className="max-w-full rounded-2xl border border-line px-3 py-1 text-left text-xs whitespace-normal text-ink-soft hover:border-sage-300 hover:text-ink">
            {ex}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted">{t('assistant.disclaimer')}</p>

      <ConfirmDialog
        open={confirmDelete}
        danger
        title={t('assistant.delete')}
        message={t('assistant.deleteBody')}
        confirmLabel={t('action.delete')}
        busy={del.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() =>
          activeId &&
          del.mutate(activeId, {
            onSuccess: () => {
              setConfirmDelete(false)
              choose(null)
            },
          })
        }
      />
    </div>
  )
}

/** "Thinking…" with the time so far, and what to expect when it takes long (multi-city trips take minutes). */
function Thinking({ conversationId }: { conversationId: string | null }) {
  const seconds = useSeconds()
  const progress = useProgress(conversationId, true)
  return (
    <div className="pl-9 text-xs text-ink-soft">
      <PlanningProgress progress={progress.data ?? null} seconds={seconds} />
    </div>
  )
}
