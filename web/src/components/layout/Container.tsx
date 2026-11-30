import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

/** Content width matches the original: ~1168px max with comfortable side padding. */
export function Container({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mx-auto w-full max-w-[1240px] px-5 sm:px-9', className)} {...rest} />
}
