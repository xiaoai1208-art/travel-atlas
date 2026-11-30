import { cn } from '../../lib/cn'

/** SVG country flag (flag-icons, MIT). Emoji flags don't render on Windows. */
export function Flag({ code, className }: { code: string; className?: string }) {
  return <span className={cn('fi shrink-0 rounded-[3px] shadow-[0_0_0_1px_rgb(0_0_0/0.08)]', `fi-${code.toLowerCase()}`, className)} aria-hidden />
}
