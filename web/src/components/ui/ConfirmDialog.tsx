import { useEffect, useRef } from 'react'
import { Button } from './Button'
import { useT } from '../../i18n/I18nProvider'

/** Confirmation before destructive actions. Uses the native <dialog> for focus trapping and Esc handling. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const t = useT()

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onCancel()
      }}
      className="m-auto w-[min(92vw,26rem)] rounded-card border border-line bg-surface p-6 text-ink shadow-pop"
    >
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="mt-2 text-sm text-ink-soft">{message}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('action.cancel')}
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={busy}>
          {confirmLabel ?? t('action.confirm')}
        </Button>
      </div>
    </dialog>
  )
}
