import type { ReactNode } from 'react'
import { TriangleExclamationPoint, Inbox, LoaderCircle, RotateCw } from 'lucide-react'
import { Button } from './Button'
import { useT } from '../../i18n/I18nProvider'

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <span className="mb-3 inline-flex size-11 items-center justify-center rounded-full bg-sage-100 text-forest-700 [&>svg]:size-5">
        {icon ?? <Inbox />}
      </span>
      <p className="text-[15px] font-medium text-ink">{title}</p>
      {description && <p className="mt-1 max-w-md text-sm text-ink-soft">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function LoadingState({ label }: { label?: string }) {
  const t = useT()
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-ink-soft" role="status">
      <LoaderCircle className="size-4 animate-spin" aria-hidden />
      {label ?? t('state.loading')}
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
