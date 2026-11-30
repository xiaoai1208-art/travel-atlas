import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/cn'

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-card border border-line bg-surface shadow-card', className)} {...rest} />
}

/** Card heading in the original style: small icon + medium-weight title. */
export function CardTitle({ icon, children, actions }: { icon?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-1.5 text-[15px] font-medium text-ink">
        {icon && <span className="text-ink [&>svg]:size-4">{icon}</span>}
        {children}
      </h2>
      {actions}
    </div>
  )
}

/** Gradient rounded-square icon used on feature cards and the logo. */
export function IconTile({ children, size = 'md' }: { children: ReactNode; size?: 'sm' | 'md' }) {
  return (
    <span
      className={cn(
        'logo-tile inline-flex shrink-0 items-center justify-center text-white',
        size === 'md' ? 'size-7 rounded-lg [&>svg]:size-4' : 'size-6 rounded-md [&>svg]:size-3.5',
      )}
      aria-hidden
    >
      {children}
    </span>
  )
}
