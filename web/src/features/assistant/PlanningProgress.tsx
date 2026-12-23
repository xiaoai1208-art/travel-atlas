import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { api } from '../../lib/api'
import { useI18n } from '../../i18n/I18nProvider'

export type Stage = 'understand' | 'bases' | 'places' | 'weather' | 'route' | 'food' | 'photos' | 'writing'
export type Progress = { stage: Stage; city?: string; i?: number; n?: number }

/** The steps shown, in order; "bases" and "photos" count as part of their neighbours. */
const STEPS: Array<{ key: Exclude<Stage, 'bases' | 'photos'>; covers: Stage[] }> = [
  { key: 'understand', covers: ['understand', 'bases'] },
  { key: 'places', covers: ['places'] },
  { key: 'weather', covers: ['weather'] },
  { key: 'route', covers: ['route'] },
  { key: 'food', covers: ['food', 'photos'] },
  { key: 'writing', covers: ['writing'] },
]

/** What the assistant is doing for this conversation, asked every 1.5 s while a reply is being made. */
export function useProgress(conversationId: string | null, active: boolean) {
  return useQuery({
    queryKey: ['assistant', 'progress', conversationId],
    queryFn: () => api<{ progress: Progress | null }>(`/assistant/conversations/${conversationId}/progress`).then((r) => r.progress),
    enabled: Boolean(conversationId) && active,
    refetchInterval: 1500,
    retry: false,
  })
}

/**
 * While the assistant works: a paper plane gliding along a dashed route, and the real steps below it —
 * the current one named (with the city on multi-city trips), the finished ones ticked. Quiet: thin
 * lines and muted colours; still for people who ask for reduced motion.
 */
export function PlanningProgress({ progress, seconds }: { progress: Progress | null; seconds: number }) {
  const { t } = useI18n()
  const stage = progress?.stage ?? 'understand'
  const at = Math.max(0, STEPS.findIndex((s) => s.covers.includes(stage)))
  const mm = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  const city = progress?.city && progress.n && progress.n > 1 ? t('progress.city', { city: progress.city, i: (progress.i ?? 0) + 1, n: progress.n }) : progress?.city
  return (
    <div className="max-w-md" role="status" aria-live="polite">
      <svg className="h-9 w-full max-w-[260px] overflow-visible text-sage-300" viewBox="0 0 260 36" aria-hidden>
        <path d="M6 30 Q 130 -6 254 30" fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3 5" />
        <circle cx="6" cy="30" r="2.5" fill="currentColor" />
        <circle cx="254" cy="30" r="2.5" fill="currentColor" />
        <g className="progress-plane">
          <path d="M2 0 L-11 -5.5 L-7 0 L-11 5.5 Z" className="fill-ink-soft" />
        </g>
      </svg>
      <ol className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px]">
        {STEPS.map((s, i) => (
          <li key={s.key} className="flex items-center gap-1.5">
            {i > 0 && <span className="text-line-strong">›</span>}
            <span className={i < at ? 'inline-flex items-center gap-0.5 text-muted' : i === at ? 'font-bold text-ink' : 'text-placeholder'}>
              {i < at && <Check className="size-3" aria-hidden />}
              {t(`progress.${s.key}`)}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-1 text-[11px] text-muted">
        {city ? `${city} · ` : ''}
        <span className="tabular-nums">{mm}</span>
        {seconds >= 45 && <span> · {t('assistant.thinkingLong')}</span>}
      </p>
    </div>
  )
}

/** Seconds since the component appeared. */
export function useSeconds(): number {
  const [sec, setSec] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setSec((x) => x + 1), 1000)
    return () => clearInterval(id)
  }, [])
  return sec
}
