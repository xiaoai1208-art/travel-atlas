import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** Small tinted pill with icon + label, shown above section and page titles. */
export function Eyebrow({
  icon,
  children,
  className,
  tone = 'default',
}: {
  icon?: ReactNode
  children: ReactNode
  className?: string
  tone?: 'default' | 'light'
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold text-forest-700 [&>svg]:size-3.5',
        tone === 'light' ? 'eyebrow-light bg-white/85' : 'bg-sage-100',
        className,
      )}
    >
      {icon}
      {children}
    </span>
  )
}

/** The page header pattern every page in the original site uses. */
export function PageHeader({
  eyebrow,
  eyebrowIcon,
  title,
  description,
  actions,
}: {
  eyebrow?: string
  eyebrowIcon?: ReactNode
  title: string
  description?: string
  actions?: ReactNode
}) {
  return (
    <header className="mb-6 flex flex-col gap-4 pt-10 sm:flex-row sm:items-end sm:justify-between sm:pt-14">
      <div>
        {eyebrow && (
          <Eyebrow icon={eyebrowIcon} className="mb-3">
            {eyebrow}
          </Eyebrow>
        )}
        <h1 className="text-3xl font-normal tracking-tight text-ink sm:text-[2.1rem]">{title}</h1>
        {description && <p className="mt-2 text-sm text-ink-soft">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </header>
  )
}

/** Centered section heading used on the home page. */
export function SectionHeading({
  eyebrow,
  eyebrowIcon,
  title,
  description,
}: {
  eyebrow?: string
  eyebrowIcon?: ReactNode
  title: string
  description?: string
}) {
  return (
    <div className="mb-9 text-center">
      {eyebrow && (
        <Eyebrow icon={eyebrowIcon} className="mb-3">
          {eyebrow}
        </Eyebrow>
      )}
      <h2 className="text-2xl font-normal text-ink sm:text-[1.75rem]">{title}</h2>
      {description && <p className="mt-2 text-sm text-ink-soft">{description}</p>}
    </div>
  )
}
