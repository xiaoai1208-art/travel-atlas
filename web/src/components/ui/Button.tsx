import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router'
import type { LinkProps } from 'react-router'
import { LoaderCircle } from 'lucide-react'
import { cn } from '../../lib/cn'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'glass'
export type ButtonSize = 'sm' | 'md'

const base =
  'inline-flex items-center justify-center gap-1.5 rounded-full font-bold whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-55'

const variants: Record<ButtonVariant, string> = {
  // The footer's deep green: white text reads clearly on it (7.6:1; the light sage was 3:1).
  primary: 'btn-primary bg-forest-700 text-white shadow-button hover:bg-forest-800',
  secondary: 'border border-line bg-surface text-ink hover:border-sage-200 hover:bg-sage-50',
  ghost: 'text-ink hover:bg-sage-100',
  danger: 'border border-line bg-surface text-danger hover:border-danger/40 hover:bg-danger/5',
  glass: 'border border-white/40 bg-white/15 text-white backdrop-blur-sm hover:bg-white/25',
}

const sizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3.5 text-xs',
  md: 'h-10 px-5 text-sm',
}

export function buttonClasses(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', extra?: string) {
  return cn(base, variants[variant], sizes[size], extra)
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: ReactNode
  loading?: boolean
}

export function Button({ variant, size, icon, loading, className, children, disabled, type, ...rest }: ButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      className={buttonClasses(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  )
}

type ButtonLinkProps = LinkProps & { variant?: ButtonVariant; size?: ButtonSize; icon?: ReactNode }

export function ButtonLink({ variant, size, icon, className, children, ...rest }: ButtonLinkProps) {
  return (
    <Link className={buttonClasses(variant, size, typeof className === 'string' ? className : undefined)} {...rest}>
      {icon}
      {children}
    </Link>
  )
}

/** Square icon-only button, used for reorder / delete actions on list rows. */
export function IconButton({
  label,
  className,
  tone = 'default',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tone?: 'default' | 'danger' }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-8 items-center justify-center rounded-lg border border-line bg-surface transition-colors disabled:opacity-40',
        tone === 'danger' ? 'text-ink-soft hover:border-danger/40 hover:text-danger' : 'text-ink-soft hover:bg-sage-50 hover:text-ink',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
