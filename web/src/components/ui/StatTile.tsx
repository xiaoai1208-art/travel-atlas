import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** Tinted summary tile: small label above a bold value. */
export function StatTile({
  label,
  value,
  hint,
  emphasis = false,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  emphasis?: boolean
}) {
  return (
    <div className="rounded-xl bg-sage-100 px-3.5 py-3">
      <div className="text-xs font-bold text-ink-soft">{label}</div>
      <div className={cn('mt-1 font-bold', emphasis ? 'text-lg text-forest-700' : 'text-[15px] text-ink')}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  )
}
