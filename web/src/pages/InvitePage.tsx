import type { ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Check, LogIn, UserPlus, Users } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { formatDateRange } from '../lib/format'
import { Button, ButtonLink } from '../components/ui/Button'
import { Flag } from '../components/ui/Flag'
import { LoadingState } from '../components/ui/States'
import { useI18n } from '../i18n/I18nProvider'
import { AuthShell, Notice, useErrorText } from '../features/auth/AuthShell'
import { useMe } from '../features/auth/queries'

type LinkPreview = {
  status: 'active' | 'revoked' | 'expired'
  role: 'editor' | 'viewer'
  trip: { id: string; name: string; destinationName: string; countryCode: string | null; startDate: string; endDate: string }
  invitedBy: string | null
  members: number
  signedIn: boolean
  alreadyMember: boolean
}

function TripSummaryCard({ p }: { p: LinkPreview }) {
  const { t, lang } = useI18n()
  return (
    <div className="rounded-xl border border-line bg-sage-50 p-4">
      <div className="flex items-center gap-2">
        {p.trip.countryCode && <Flag code={p.trip.countryCode} className="rounded-sm" />}
        <div className="truncate text-lg font-medium text-ink">{p.trip.name}</div>
      </div>
      <div className="mt-1 text-[13px] text-ink-soft">{p.trip.destinationName}</div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-soft">
        <span className="inline-flex items-center gap-1">
          <CalendarDays className="size-3.5" aria-hidden /> {formatDateRange(p.trip.startDate, p.trip.endDate, lang)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Users className="size-3.5" aria-hidden /> {t('share.cardShared', { n: p.members })}
        </span>
      </div>
      <div className="mt-3 text-[13px] text-ink">{t(p.role === 'editor' ? 'share.invitedAsEditor' : 'share.invitedAsViewer', { name: p.invitedBy ?? '—' })}</div>
    </div>
  )
}

/** Opened from an invite link. Works before signing in; joining needs an account. */
export function InvitePage() {
  const { t } = useI18n()
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const me = useMe()
  const errorText = useErrorText()
  const q = useQuery({
    queryKey: ['auth', 'invite', token, me.data?.user?.id ?? null],
    queryFn: () => api<LinkPreview>(`/invites/${encodeURIComponent(token)}`),
    enabled: !me.isPending,
    retry: false,
  })
  const join = useMutation({
    mutationFn: () => api<{ tripId: string }>(`/invites/${encodeURIComponent(token)}/accept`, { method: 'POST' }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['trips'] })
      navigate(`/trips/${r.tripId}`, { replace: true })
    },
  })

  if (me.isPending || q.isPending) return <LoadingState />
  if (q.isError) {
    return (
      <AuthShell title={t('share.invite.title')}>
        <Notice tone="error">{q.error instanceof ApiError && q.error.status === 404 ? t('auth.err.inviteNotFound') : errorText(q.error)}</Notice>
      </AuthShell>
    )
  }

  const p = q.data
  const here = `/invite/${token}`
  let body: ReactNode
  if (p.alreadyMember) {
    body = (
      <>
        <Notice tone="success">{t('share.invite.alreadyMember')}</Notice>
        <ButtonLink to={`/trips/${p.trip.id}`} className="mt-4 w-full">
          {t('share.invite.open')}
        </ButtonLink>
      </>
    )
  } else if (p.status !== 'active') {
    body = <Notice tone="error">{t(p.status === 'revoked' ? 'auth.err.inviteRevoked' : 'auth.err.inviteExpired')}</Notice>
  } else if (me.data?.user) {
    body = (
      <>
        {join.isError && (
          <div className="mb-3">
            <Notice tone="error">{errorText(join.error)}</Notice>
          </div>
        )}
        <p className="mb-3 text-[13px] text-ink-soft">{t('share.invite.signedInAs', { name: me.data.user.name })}</p>
        <Button className="w-full" loading={join.isPending} onClick={() => join.mutate()} icon={<Check className="size-4" />}>
          {t('share.invite.accept')}
        </Button>
      </>
    )
  } else {
    body = (
      <>
        <p className="mb-4 text-[13px] leading-relaxed text-ink-soft">{t('share.invite.needAccount')}</p>
        <div className="flex flex-col gap-2">
          <ButtonLink to={`/signup?invite=${encodeURIComponent(token)}&next=${encodeURIComponent(here)}`} icon={<UserPlus className="size-4" />}>
            {t('share.invite.signupCta')}
          </ButtonLink>
          <Link to={`/login?next=${encodeURIComponent(here)}`} className="inline-flex items-center justify-center gap-1.5 self-center text-[13px] font-bold text-ink-soft hover:text-ink">
            <LogIn className="size-3.5" aria-hidden /> {t('share.invite.loginCta')}
          </Link>
        </div>
      </>
    )
  }

  return (
    <AuthShell title={t('share.invite.title')}>
      <TripSummaryCard p={p} />
      <div className="mt-5">{body}</div>
    </AuthShell>
  )
}
