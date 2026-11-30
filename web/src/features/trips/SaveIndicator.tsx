import { Check, CloudOff, LoaderCircle } from 'lucide-react'
import type { SaveStatus } from '../../hooks/useAutosave'
import { useT } from '../../i18n/I18nProvider'

export function SaveIndicator({ status }: { status: SaveStatus }) {
  const t = useT()
  if (status === 'idle') return null
  const map = {
    pending: { icon: <LoaderCircle className="size-3 animate-spin" />, text: t('save.pending'), cls: 'text-muted' },
    saving: { icon: <LoaderCircle className="size-3 animate-spin" />, text: t('save.saving'), cls: 'text-muted' },
    saved: { icon: <Check className="size-3" />, text: t('save.saved'), cls: 'text-forest-700' },
    error: { icon: <CloudOff className="size-3" />, text: t('save.error'), cls: 'text-danger' },
    invalid: { icon: <CloudOff className="size-3" />, text: t('save.invalid'), cls: 'text-warning' },
  } as const
  const s = map[status]
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${s.cls}`} role="status" aria-live="polite">
      {s.icon}
      {s.text}
    </span>
  )
}
