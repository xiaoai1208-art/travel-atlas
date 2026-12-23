import { Compass } from 'lucide-react'
import { cn } from '../../lib/cn'
import { LogoDecor } from './LogoDecor'
import type { HatFestive } from '../../features/assistant/festive'

export function Logo({ inverted = false, preview, markOnly = false }: { inverted?: boolean; preview?: { kind: HatFestive | null; winter: boolean }; markOnly?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="logo-tile group/logo relative inline-flex size-9 shrink-0 items-center justify-center rounded-xl shadow-button" aria-hidden>
        <span className="relative z-[1] inline-flex size-5 items-center justify-center rounded-full bg-white/90">
          <Compass className="size-3.5 text-sage-500" strokeWidth={2.5} />
        </span>
        <LogoDecor preview={preview} />
      </span>
      {!markOnly && (
        <span className={cn('font-display text-[15px] font-extrabold tracking-wide whitespace-nowrap', inverted ? 'text-white' : 'text-forest-700')}>
          TRAVEL ATLAS
        </span>
      )}
    </span>
  )
}
