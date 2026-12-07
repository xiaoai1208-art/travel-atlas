import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { KeyRound, LogIn, Mail, UserPlus } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/Field'
import { LoadingState } from '../components/ui/States'
import { useI18n } from '../i18n/I18nProvider'
import { AuthShell, Notice, useErrorText } from '../features/auth/AuthShell'
import { PASSWORD_MIN, safeNext, useForgotPassword, useLogin, useMe, useResetPassword, useSignup } from '../features/auth/queries'

const linkCls = 'font-bold text-forest-700 hover:underline'

function withParams(path: string, params: Record<string, string | null | undefined>) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v)
  const s = q.toString()
  return s ? `${path}?${s}` : path
}

export function LoginPage() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const navigate = useNavigate()
  const me = useMe()
  const login = useLogin()
  const errorText = useErrorText()
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [password, setPassword] = useState('')

  if (me.data?.user && !login.isSuccess) return <Navigate to={next} replace />

  function submit(e: FormEvent) {
    e.preventDefault()
    login.mutate({ email, password }, { onSuccess: () => navigate(next, { replace: true }) })
  }

  return (
    <AuthShell
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      footer={
        <>
          {t('auth.login.noAccount')}{' '}
          <Link to={withParams('/signup', { next: params.get('next'), email: email || null })} className={linkCls}>
            {t('auth.signup.cta')}
          </Link>
        </>
      }
    >
      {me.data?.firstAccount && (
        <div className="mb-4">
          <Notice>
            {t('auth.firstAccountHint')}{' '}
            <Link to="/signup" className={linkCls}>
              {t('auth.signup.cta')}
            </Link>
          </Notice>
        </div>
      )}
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <TextField label={t('auth.email')} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField label={t('auth.password')} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        {login.isError && <Notice tone="error">{errorText(login.error)}</Notice>}
        <Button type="submit" loading={login.isPending} disabled={!email || !password} icon={<LogIn className="size-4" />}>
          {t('auth.login.cta')}
        </Button>
        <Link to={withParams('/forgot-password', { email: email || null })} className="self-center text-[13px] font-bold text-ink-soft hover:text-ink">
          {t('auth.forgot.link')}
        </Link>
      </form>
    </AuthShell>
  )
}

export function SignupPage() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  // Came from a trip invite link: no sign-up code needed, and the trip opens right after.
  const inviteToken = params.get('invite') ?? undefined
  const navigate = useNavigate()
  const me = useMe()
  const signup = useSignup()
  const errorText = useErrorText()
  const [name, setName] = useState('')
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [touched, setTouched] = useState(false)

  if (me.data?.user && !signup.isSuccess) return <Navigate to={next} replace />
  if (me.isPending) return <LoadingState />
  const needsCode = Boolean(me.data?.signupCode && !me.data.firstAccount && !inviteToken)
  const shortPw = password.length > 0 && password.length < PASSWORD_MIN

  function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (password.length < PASSWORD_MIN) return
    signup.mutate(
      { name, email, password, ...(needsCode ? { code } : {}), ...(inviteToken ? { inviteToken } : {}) },
      { onSuccess: (r) => navigate(r.joinedTripId ? `/trips/${r.joinedTripId}` : next, { replace: true }) },
    )
  }

  return (
    <AuthShell
      title={t('auth.signup.title')}
      subtitle={inviteToken ? t('auth.signup.subtitleInvite') : t('auth.signup.subtitle')}
      footer={
        <>
          {t('auth.signup.haveAccount')}{' '}
          <Link to={withParams('/login', { next: params.get('next'), email: email || null })} className={linkCls}>
            {t('auth.login.cta')}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {me.data?.firstAccount && <Notice>{t('auth.firstAccountNote')}</Notice>}
        <TextField label={t('auth.name')} autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} hint={t('auth.nameHint')} />
        <TextField
          label={t('auth.email')}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label={t('auth.password')}
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={touched && shortPw ? t('auth.err.passwordShort') : undefined}
          hint={t('auth.passwordHint', { n: PASSWORD_MIN })}
        />
        {needsCode && (
          <TextField label={t('auth.signupCode')} autoComplete="off" required value={code} onChange={(e) => setCode(e.target.value)} hint={t('auth.signupCodeHint')} />
        )}
        {signup.isError && <Notice tone="error">{errorText(signup.error)}</Notice>}
        <Button type="submit" loading={signup.isPending} disabled={!email || !password || (needsCode && !code.trim())} icon={<UserPlus className="size-4" />}>
          {t('auth.signup.cta')}
        </Button>
        <p className="text-center text-[11px] leading-relaxed text-muted">{t('auth.signup.privacy')}</p>
      </form>
    </AuthShell>
  )
}

export function ForgotPasswordPage() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const [email, setEmail] = useState(params.get('email') ?? '')
  const forgot = useForgotPassword()
  const errorText = useErrorText()

  return (
    <AuthShell
      title={t('auth.forgot.title')}
      subtitle={t('auth.forgot.subtitle')}
      footer={
        <Link to="/login" className={linkCls}>
          {t('auth.backToLogin')}
        </Link>
      }
    >
      {forgot.isSuccess ? (
        <Notice tone="success">{t('auth.forgot.noMail')}</Notice>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            forgot.mutate({ email })
          }}
          className="flex flex-col gap-4"
          noValidate
        >
          <TextField label={t('auth.email')} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          {forgot.isError && <Notice tone="error">{errorText(forgot.error)}</Notice>}
          <Button type="submit" loading={forgot.isPending} disabled={!email} icon={<Mail className="size-4" />}>
            {t('auth.forgot.cta')}
          </Button>
        </form>
      )}
    </AuthShell>
  )
}

export function ResetPasswordPage() {
  const { t } = useI18n()
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const reset = useResetPassword()
  const errorText = useErrorText()
  const [password, setPassword] = useState('')
  const [touched, setTouched] = useState(false)
  const short = password.length < PASSWORD_MIN

  return (
    <AuthShell
      title={t('auth.reset.title')}
      subtitle={t('auth.reset.subtitle')}
      footer={
        <Link to="/forgot-password" className={linkCls}>
          {t('auth.reset.newLink')}
        </Link>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setTouched(true)
          if (short) return
          reset.mutate({ token, password }, { onSuccess: () => navigate('/', { replace: true }) })
        }}
        className="flex flex-col gap-4"
        noValidate
      >
        <TextField
          label={t('auth.newPassword')}
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={touched && short ? t('auth.err.passwordShort') : undefined}
          hint={t('auth.passwordHint', { n: PASSWORD_MIN })}
        />
        {reset.isError && <Notice tone="error">{errorText(reset.error)}</Notice>}
        <Button type="submit" loading={reset.isPending} disabled={!password} icon={<KeyRound className="size-4" />}>
          {t('auth.reset.cta')}
        </Button>
      </form>
    </AuthShell>
  )
}
