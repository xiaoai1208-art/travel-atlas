import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2, Users } from 'lucide-react'
import { api } from '../../lib/api'
import { formatDate } from '../../lib/format'
import { Card, CardTitle } from '../../components/ui/Card'
import { IconButton } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { LoadingState, ErrorState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import { Notice, useErrorText } from './AuthShell'

type Listing = { id: string; email: string; name: string; isAdmin: boolean; createdAt: string; trips: number; lastSeen: string | null }

/** Administrator: everyone with an account here, and removing an account (with all of its own data). */
export function UserAdmin() {
  const { t, lang } = useI18n()
  const qc = useQueryClient()
  const errorText = useErrorText()
  const q = useQuery({ queryKey: ['auth', 'users'], queryFn: () => api<{ users: Listing[] }>('/auth/users') })
  const del = useMutation({
    mutationFn: (id: string) => api<void>(`/auth/users/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['auth', 'users'] }),
  })
  const [confirm, setConfirm] = useState<Listing | null>(null)

  return (
    <Card className="p-5">
      <CardTitle icon={<Users />}>{t('admin.users', { n: q.data?.users.length ?? 0 })}</CardTitle>
      <p className="mt-1 text-[13px] text-ink-soft">{t('admin.usersBody')}</p>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message={errorText(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {q.data.users.map((u) => (
            <li key={u.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-bold text-ink">
                  {u.name} {u.isAdmin && <span className="ml-1 rounded-full bg-sage-100 px-2 py-0.5 text-[10px] text-forest-700">{t('admin.adminBadge')}</span>}
                </div>
                <div className="truncate text-xs text-ink-soft">
                  {u.email} · {t('admin.joined', { date: formatDate(u.createdAt.slice(0, 10), lang) })} · {t('admin.trips', { n: u.trips })}
                </div>
              </div>
              {!u.isAdmin && (
                <IconButton label={t('admin.delete', { name: u.name })} tone="danger" onClick={() => setConfirm(u)}>
                  <Trash2 className="size-4" />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {del.isError && <Notice tone="error">{errorText(del.error)}</Notice>}
      <ConfirmDialog
        open={confirm !== null}
        title={t('admin.deleteTitle', { name: confirm?.name ?? '' })}
        message={t('admin.deleteBody')}
        confirmLabel={t('admin.deleteCta')}
        busy={del.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm && del.mutate(confirm.id, { onSettled: () => setConfirm(null) })}
      />
    </Card>
  )
}
