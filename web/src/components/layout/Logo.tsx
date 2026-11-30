import { Compass } from 'lucide-react'
import { cn } from '../../lib/cn'

export function Logo({ inverted = false }: { inverted?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="logo-tile inline-flex size-9 items-center justify-center rounded-xl shadow-button" aria-hidden>
        <span className="inline-flex size-5 items-center justify-center rounded-full bg-white/90">
          <Compass className="size-3.5 text-sage-500" strokeWidth={2.5} />
        </span>
      </span>
      <span className={cn('font-display text-[15px] font-extrabold tracking-wide', inverted ? 'text-white' : 'text-forest-700')}>
        TRAVEL ATLAS
      </span>
    </span>
  )
}
