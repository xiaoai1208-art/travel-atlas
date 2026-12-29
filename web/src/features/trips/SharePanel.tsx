import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Check, Copy, Link2, LogOut, RefreshCw, Share2, Trash2, UserMinus, Users, X } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { LoadingState, ErrorState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'
import { formatDate } from '../../lib/format'
import { Notice, useErrorText } from '../auth/AuthShell'
import { useMe } from '../auth/queries'
import { AdminOnly } from '../auth/RequireAuth'
import { inviteUrl, useMemberActions, useTripMembers } from './members'
import type { InviteLink, Member, Role } from './members'

export const roleLabel: Record<Role, MessageKey> = { owner: 'share.role.owner', editor: 'share.role.editor', viewer: 'share.role.viewer' }

function initial(name: string) {
  const s = name.trim()
  return s ? (/[㐀-鿿]/.test(s[0]) ? s[0] : s[0].toUpperCase()) : '?'
}

/** One invite link (can edit / can view): copy, share, make a new one, or turn it off. */
function LinkRow({ tripId, tripName, role, link }: { tripId: string; tripName: string; role: 'editor' | 'viewer'; link: InviteLink | undefined }) {
  const { t, lang } = useI18n()
  const actions = useMemberActions(tripId)
  const errorText = useErrorText()
  const [copied, setCopied] = useState(false)
  const appUrl = useMe().data?.appUrl
  const url = link ? inviteUrl(link.token, appUrl) : ''
  const message = t('share.message', { trip: tripName, url })
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator
  const error = actions.createLink.error ?? actions.revokeLink.error

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="rounded-xl border border-line p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-ink">{t(role === 'editor' ? 'share.link.editor' : 'share.link.viewer')}</div>
          <div className="mt-0.5 text-xs leading-relaxed text-ink-soft">{t(role === 'editor' ? 'share.role.editorHint' : 'share.role.viewerHint')}</div>
        </div>
        {!link && (
          <Button size="sm" variant="secondary" loading={actions.createLink.isPending && actions.createLink.variables === role} onClick={() => actions.createLink.mutate(role)} icon={<Link2 className="size-3.5" />}>
            {t('share.link.create')}
          </Button>
        )}
      </div>
      {link && (
        <>
          <div className="mt-2.5 flex items-center gap-2">
            <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label={t('share.link.label')} className="field-control h-9 min-w-0 flex-1 text-xs" />
            <Button size="sm" onClick={copy} icon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}>
              {t(copied ? 'share.copied' : 'share.copy')}
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-soft">
            <span>
              {t('share.link.expires', { date: formatDate(link.expiresAt.slice(0, 10), lang) })} · {t('share.link.uses', { n: link.uses })}
            </span>
            <span className="ml-auto flex flex-wrap gap-1.5">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-7 items-center rounded-lg border border-line px-2.5 font-bold text-ink hover:bg-sage-50"
              >
                WhatsApp
              </a>
              {canShare && (
                <button
                  type="button"
                  onClick={() => void navigator.share({ title: tripName, text: message, url }).catch(() => undefined)}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-line px-2.5 font-bold text-ink hover:bg-sage-50"
                >
                  <Share2 className="size-3" aria-hidden /> {t('share.link.share')}
                </button>
              )}
              <IconButton label={t('share.link.renew')} onClick={() => actions.createLink.mutate(role)} disabled={actions.createLink.isPending}>
                <RefreshCw className="size-3.5" />
              </IconButton>
              <IconButton label={t('share.link.revoke')} tone="danger" onClick={() => actions.revokeLink.mutate(link.id)} disabled={actions.revokeLink.isPending}>
                <Trash2 className="size-3.5" />
              </IconButton>
            </span>
          </div>
        </>
      )}
      {error && (
        <div className="mt-2">
          <Notice tone="error">{errorText(error)}</Notice>
        </div>
      )}
    </div>
  )
}

function MemberRow({ m, canManage, tripId }: { m: Member; canManage: boolean; tripId: string }) {
  const { t } = useI18n()
  const actions = useMemberActions(tripId)
  const errorText = useErrorText()
  const [confirm, setConfirm] = useState(false)
  const error = actions.setRole.error ?? actions.remove.error
  return (
    <li className="py-3">
      <div className="flex items-center gap-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-sage-100 text-sm font-bold text-forest-700" aria-hidden>
          {initial(m.name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-ink">
            {m.name}
            {m.isYou && <span className="ml-1 font-normal text-ink-soft">{t('share.you')}</span>}
          </div>
          <div className="truncate text-xs text-ink-soft">{m.email}</div>
        </div>
        {canManage && !m.isYou ? (
          <>
            <select
              className="field-control h-8 w-auto py-0 text-xs"
              value={m.role}
              aria-label={t('share.roleFor', { name: m.name })}
              disabled={actions.setRole.isPending}
              onChange={(e) => actions.setRole.mutate({ userId: m.userId, role: e.target.value as Role })}
            >
              {(['owner', 'editor', 'viewer'] as const).map((r) => (
                <option key={r} value={r}>
                  {t(roleLabel[r])}
                </option>
              ))}
            </select>
            <IconButton label={t('share.remove', { name: m.name })} tone="danger" onClick={() => setConfirm(true)}>
              <UserMinus className="size-4" />
            </IconButton>
          </>
        ) : (
          <span className="rounded-full bg-sage-100 px-2.5 py-0.5 text-xs font-bold text-forest-700">{t(roleLabel[m.role])}</span>
        )}
      </div>
      {error && (
        <div className="mt-2">
          <Notice tone="error">{errorText(error)}</Notice>
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        title={t('share.removeTitle', { name: m.name })}
        message={t('share.removeBody')}
        confirmLabel={t('share.removeCta')}
        busy={actions.remove.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => actions.remove.mutate(m.userId, { onSettled: () => setConfirm(false) })}
      />
    </li>
  )
}

/** "Share" dialog on a trip: invite links, who is on it, roles, leaving. */
export function SharePanel({ tripId, tripName, onClose }: { tripId: string; tripName: string; onClose: () => void }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const q = useTripMembers(tripId)
  const actions = useMemberActions(tripId)
  const errorText = useErrorText()
  const navigate = useNavigate()
  const [confirmLeave, setConfirmLeave] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (el && !el.open) el.showModal()
    return () => el?.close()
  }, [])

  const isOwner = q.data?.myRole === 'owner'
  const appUrl = useMe().data?.appUrl
  // Links to localhost only work on this computer: say so until the public address is set.
  const isLocalOnly = !appUrl && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)
  const owners = q.data?.members.filter((m) => m.role === 'owner').length ?? 0
  const canLeave = q.data ? !isOwner || owners > 1 : false

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      aria-labelledby="share-title"
      className="m-auto max-h-[90dvh] w-[min(94vw,34rem)] overflow-y-auto rounded-card border border-line bg-surface p-0 text-ink shadow-pop"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-4">
        <h2 id="share-title" className="inline-flex items-center gap-2 text-lg font-medium">
          <Users className="size-5 text-sage-500" aria-hidden /> {t('share.title')}
        </h2>
        <IconButton label={t('action.close')} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>
      <div className="px-5 py-4">
        {q.isPending ? (
          <LoadingState />
        ) : q.isError ? (
          <ErrorState message={errorText(q.error)} onRetry={() => q.refetch()} />
        ) : (
          <>
            {isOwner ? (
              <section>
                <p className="mb-3 text-sm leading-relaxed text-ink-soft">{t('share.intro')}</p>
                <div className="flex flex-col gap-2.5">
                  {(['editor', 'viewer'] as const).map((role) => (
                    <LinkRow key={role} tripId={tripId} tripName={tripName} role={role} link={q.data.links.find((l) => l.role === role)} />
                  ))}
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-muted">{t('share.linkNote')}</p>
                {/* Setup advice (README, ngrok, server/.env) is for whoever runs the app, not the people it invites. */}
                {isLocalOnly && <AdminOnly fallback={<Notice>{t('share.localOnlyUser')}</Notice>}><Notice>{t('share.localOnly')}</Notice></AdminOnly>}
              </section>
            ) : (
              <Notice>{t(q.data.myRole === 'viewer' ? 'share.youAreViewer' : 'share.onlyOwnerInvites')}</Notice>
            )}
            <section className="mt-5">
              <h3 className="text-xs font-bold text-ink">{t('share.members', { n: q.data.members.length })}</h3>
              <ul className="divide-y divide-line">
                {q.data.members.map((m) => (
                  <MemberRow key={m.userId} m={m} canManage={isOwner} tripId={tripId} />
                ))}
              </ul>
            </section>
            {canLeave && (
              <div className="mt-4 border-t border-line pt-4">
                <Button variant="danger" size="sm" icon={<LogOut className="size-3.5" />} onClick={() => setConfirmLeave(true)}>
                  {t('share.leave')}
                </Button>
                {actions.leave.isError && (
                  <div className="mt-2">
                    <Notice tone="error">{errorText(actions.leave.error)}</Notice>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirmLeave}
        title={t('share.leaveTitle')}
        message={t('share.leaveBody')}
        confirmLabel={t('share.leave')}
        busy={actions.leave.isPending}
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() =>
          actions.leave.mutate(undefined, {
            onSuccess: () => navigate('/trips', { replace: true }),
            onSettled: () => setConfirmLeave(false),
          })
        }
      />
    </dialog>
  )
}
