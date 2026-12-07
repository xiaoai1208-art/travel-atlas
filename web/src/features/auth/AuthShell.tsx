import type { ReactNode } from 'react'
import { ApiError } from '../../lib/api'
import { Card } from '../../components/ui/Card'
import { Container } from '../../components/layout/Container'
import { useT } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'

/** Centred card used by the sign-in, sign-up, reset and invitation pages. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="bg-sage-100/60">
      <Container className="flex min-h-[calc(100dvh-3.5rem-1px)] flex-col items-center justify-center py-12">
        <Card className="w-full max-w-md p-6 sm:p-8">
          <h1 className="text-2xl font-normal text-ink">{title}</h1>
          {subtitle && <div className="mt-2 text-sm leading-relaxed text-ink-soft">{subtitle}</div>}
          <div className="mt-6">{children}</div>
        </Card>
        {footer && <div className="mt-5 text-center text-[13px] text-ink-soft">{footer}</div>}
      </Container>
    </div>
  )
}

/** Inline notice inside an auth card. */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success'; children: ReactNode }) {
  const cls =
    tone === 'error'
      ? 'border-danger/30 bg-danger/5 text-danger'
      : tone === 'success'
        ? 'border-sage-200 bg-sage-50 text-forest-700'
        : 'border-line bg-sage-50 text-ink-soft'
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-3.5 py-2.5 text-[13px] leading-relaxed ${cls}`}>
      {children}
    </div>
  )
}

const ERROR_KEYS: Record<string, MessageKey> = {
  invalid_credentials: 'auth.err.invalidCredentials',
  too_many_attempts: 'auth.err.tooMany',
  email_taken: 'auth.err.emailTaken',
  password_too_short: 'auth.err.passwordShort',
  password_too_long: 'auth.err.passwordLong',
  invalid_email: 'auth.err.invalidEmail',
  reset_invalid: 'auth.err.resetInvalid',
  signup_code: 'auth.err.signupCode',
  invite_not_found: 'auth.err.inviteNotFound',
  invite_revoked: 'auth.err.inviteRevoked',
  invite_expired: 'auth.err.inviteExpired',
  last_owner: 'share.err.lastOwner',
  wrong_password: 'auth.err.wrongPassword',
  forbidden: 'auth.err.forbidden',
  bad_origin: 'auth.err.badOrigin',
  network: 'auth.err.network',
}

/** A readable, translated message for an error from the server. */
export function useErrorText() {
  const t = useT()
  return (err: unknown): string => {
    if (err instanceof ApiError) {
      const key = ERROR_KEYS[err.code]
      return key ? t(key) : err.message
    }
    return err instanceof Error ? err.message : String(err)
  }
}
