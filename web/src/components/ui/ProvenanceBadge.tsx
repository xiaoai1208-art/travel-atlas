import { BadgeCheck, Calculator, PencilLine, CircleSlash, Sparkles } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useT } from '../../i18n/I18nProvider'

/** Where a piece of information came from. Shown next to any data that is not plainly user-typed. */
export type Provenance = 'verified' | 'estimated' | 'user' | 'unavailable' | 'planner'

const styles: Record<Provenance, string> = {
  verified: 'bg-sage-100 text-forest-700',
  estimated: 'bg-amber-50 text-warning',
  user: 'bg-sky-50 text-sky-800',
  unavailable: 'bg-page text-muted',
  planner: 'bg-sage-50 text-ink-soft',
}

const icons = {
  verified: BadgeCheck,
  estimated: Calculator,
  user: PencilLine,
  unavailable: CircleSlash,
  planner: Sparkles,
} as const

export function ProvenanceBadge({ kind, source, className }: { kind: Provenance; source?: string; className?: string }) {
  const t = useT()
  const Icon = icons[kind]
  const label = t(`provenance.${kind}`)
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold', styles[kind], className)}
      title={source ? `${label} · ${source}` : label}
    >
      <Icon className="size-3" aria-hidden />
      {label}
    </span>
  )
}
