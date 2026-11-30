import { useId } from 'react'
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

type FieldShellProps = { label: string; error?: string; hint?: string; children: (id: string, describedBy?: string) => ReactNode; className?: string }

/** Bold small label above a full-width control, with optional hint / error. */
export function FieldShell({ label, error, hint, children, className }: FieldShellProps) {
  const id = useId()
  const msgId = `${id}-msg`
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-xs font-bold text-ink">
        {label}
      </label>
      {children(id, error || hint ? msgId : undefined)}
      {error ? (
        <p id={msgId} className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={msgId} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

type Common = { label: string; error?: string; hint?: string; wrapperClassName?: string }

export function TextField({ label, error, hint, wrapperClassName, className, ...rest }: Common & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <FieldShell label={label} error={error} hint={hint} className={wrapperClassName}>
      {(id, describedBy) => (
        <input id={id} aria-invalid={!!error || undefined} aria-describedby={describedBy} className={cn('field-control', className)} {...rest} />
      )}
    </FieldShell>
  )
}

export function SelectField({
  label,
  error,
  hint,
  wrapperClassName,
  className,
  children,
  ...rest
}: Common & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <FieldShell label={label} error={error} hint={hint} className={wrapperClassName}>
      {(id, describedBy) => (
        <select id={id} aria-invalid={!!error || undefined} aria-describedby={describedBy} className={cn('field-control', className)} {...rest}>
          {children}
        </select>
      )}
    </FieldShell>
  )
}

export function TextAreaField({ label, error, hint, wrapperClassName, className, ...rest }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <FieldShell label={label} error={error} hint={hint} className={wrapperClassName}>
      {(id, describedBy) => (
        <textarea
          id={id}
          aria-invalid={!!error || undefined}
          aria-describedby={describedBy}
          className={cn('field-control min-h-24 resize-y', className)}
          {...rest}
        />
      )}
    </FieldShell>
  )
}
