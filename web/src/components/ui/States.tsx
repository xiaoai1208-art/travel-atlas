import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { TriangleExclamationPoint, Inbox, RotateCw } from 'lucide-react'
import { Button } from './Button'
import { Mascot, type MascotMood } from './Mascot'
import { useT } from '../../i18n/I18nProvider'

export function EmptyState({
  icon,
  mascot,
  title,
  description,
  action,
}: {
  icon?: ReactNode
  /** The suitcase instead of the icon — only on the trips list and the 404 page. */
  mascot?: MascotMood
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {mascot ? (
        <Mascot mood={mascot} size={64} className="mb-2 text-ink" />
      ) : (
        <span className="mb-3 inline-flex size-11 items-center justify-center rounded-full bg-sage-100 text-forest-700 [&>svg]:size-5">
          {icon ?? <Inbox />}
        </span>
      )}
      <p className="text-[15px] font-medium text-ink">{title}</p>
      {description && <p className="mt-1 max-w-md text-sm text-ink-soft">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

/**
 * Spinner + label. With `slow`, the message grows as the wait gets longer, so a first-time lookup
 * (which can take up to a minute) never looks frozen: elapsed seconds, then why, then a reassurance.
 */
export function LoadingState({ label, slow = false }: { label?: string; slow?: boolean }) {
  const t = useT()
  const [secs, setSecs] = useState(0)
  useEffect(() => {
    if (!slow) return
    const id = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [slow])
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-sm text-ink-soft" role="status" aria-live="polite">
      <span className="flex items-center gap-2">
        <Mascot mood="walk" size={28} className="text-ink" />
        {label ?? t('state.loading')}
        {slow && secs >= 3 && <span className="text-muted tabular-nums">{t('state.seconds', { n: secs })}</span>}
      </span>
      {slow && secs >= 8 && (
        <div className="w-56 overflow-hidden rounded-full bg-sage-100" aria-hidden>
          <div className="h-1 rounded-full bg-sage-500 transition-all duration-1000" style={{ width: `${Math.min(92, 15 + secs * 1.5)}%` }} />
        </div>
      )}
      {slow && secs >= 8 && <p className="max-w-sm text-center text-[11px] text-muted">{t(secs >= 30 ? 'state.slowStill' : 'state.slowWhy')}</p>}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const t = useT()
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center" role="alert">
      <span className="mb-3 inline-flex size-11 items-center justify-center rounded-full bg-danger/10 text-danger">
        <TriangleExclamationPoint className="size-5" aria-hidden />
      </span>
      <p className="text-[15px] font-medium text-ink">{t('state.errorTitle')}</p>
      <p className="mt-1 max-w-md text-sm text-ink-soft">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" icon={<RotateCw className="size-3.5" />} onClick={onRetry}>
          {t('action.retry')}
        </Button>
      )}
    </div>
  )
}

/** Inline marker for a field whose data the source did not provide. */
export function Unavailable() {
  const t = useT()
  return <span className="text-muted italic">{t('data.unavailable')}</span>
}
