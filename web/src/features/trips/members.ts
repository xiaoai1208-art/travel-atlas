import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'

export type Role = 'owner' | 'editor' | 'viewer'
export type Member = { userId: string; name: string; email: string; role: Role; addedAt: string; isYou: boolean }
export type InviteLink = { id: string; tripId: string; role: 'editor' | 'viewer'; token: string; createdAt: string; expiresAt: string; uses: number }
export type MembersView = { myRole: Role | null; members: Member[]; links: InviteLink[] }

const key = (tripId: string) => ['trip', tripId, 'members'] as const

/**
 * The page address a friend opens to join: the public address (APP_URL in server/.env) when set,
 * otherwise the address this browser uses.
 */
export function inviteUrl(token: string, appUrl?: string | null) {
  return `${appUrl || window.location.origin}/invite/${token}`
}

export function useTripMembers(tripId: string | undefined) {
  return useQuery({ queryKey: key(tripId ?? ''), queryFn: () => api<MembersView>(`/trips/${tripId}/members`), enabled: Boolean(tripId) })
}

export function useMemberActions(tripId: string) {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key(tripId) })
    void qc.invalidateQueries({ queryKey: ['trips'] })
  }
  return {
    createLink: useMutation({
      mutationFn: (role: 'editor' | 'viewer') => api<{ link: InviteLink }>(`/trips/${tripId}/links`, { method: 'POST', body: { role } }),
      onSuccess: refresh,
    }),
    revokeLink: useMutation({
      mutationFn: (linkId: string) => api<void>(`/trips/${tripId}/links/${linkId}`, { method: 'DELETE' }),
      onSuccess: refresh,
    }),
    setRole: useMutation({
      mutationFn: (v: { userId: string; role: Role }) => api<{ members: Member[] }>(`/trips/${tripId}/members/${v.userId}`, { method: 'PATCH', body: { role: v.role } }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (userId: string) => api<void>(`/trips/${tripId}/members/${userId}`, { method: 'DELETE' }),
      onSuccess: refresh,
    }),
    leave: useMutation({
      mutationFn: () => api<void>(`/trips/${tripId}/members/me`, { method: 'DELETE' }),
      onSuccess: () => {
        qc.removeQueries({ queryKey: ['trip', tripId] })
        void qc.invalidateQueries({ queryKey: ['trips'] })
      },
    }),
  }
}
