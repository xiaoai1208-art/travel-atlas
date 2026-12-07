import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'

export type User = { id: string; email: string; name: string; isAdmin: boolean; createdAt: string }
/** signupCode: sign-up needs the code the owner set (SIGNUP_CODE). */
export type Me = { user: User | null; firstAccount: boolean; signupCode?: boolean; appUrl?: string | null }

export const ME_KEY = ['auth', 'me'] as const

/** Who is signed in (null when nobody is). Never errors with 401: the endpoint is public. */
export function useMe() {
  return useQuery({ queryKey: ME_KEY, queryFn: () => api<Me>('/auth/me'), staleTime: 5 * 60_000 })
}

export function useUser(): User | null {
  return useMe().data?.user ?? null
}

/**
 * After signing in or out, everything cached belongs to the previous person: drop it, then store
 * the new "me" so the app switches over without a flash.
 */
function useSwitchUser() {
  const qc = useQueryClient()
  return (user: User | null) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' })
    qc.setQueryData<Me>(ME_KEY, { firstAccount: false, user })
    void qc.invalidateQueries({ queryKey: ME_KEY })
  }
}

export function useLogin() {
  const switchTo = useSwitchUser()
  return useMutation({
    mutationFn: (body: { email: string; password: string }) => api<{ user: User }>('/auth/login', { method: 'POST', body }),
    onSuccess: (r) => switchTo(r.user),
  })
}

export function useSignup() {
  const switchTo = useSwitchUser()
  return useMutation({
    mutationFn: (body: { email: string; name: string; password: string; code?: string; inviteToken?: string }) =>
      api<{ user: User; joinedTripId: string | null }>('/auth/signup', { method: 'POST', body }),
    onSuccess: (r) => switchTo(r.user),
  })
}

export function useLogout() {
  const switchTo = useSwitchUser()
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => switchTo(null),
  })
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (body: { email: string }) => api<{ ok: true }>('/auth/forgot', { method: 'POST', body }),
  })
}

export function useResetPassword() {
  const switchTo = useSwitchUser()
  return useMutation({
    mutationFn: (body: { token: string; password: string }) => api<{ user: User }>('/auth/reset', { method: 'POST', body }),
    onSuccess: (r) => switchTo(r.user),
  })
}

export function useUpdateProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { name: string }) => api<{ user: User }>('/auth/me', { method: 'PATCH', body }),
    onSuccess: (r) => qc.setQueryData<Me>(ME_KEY, (m) => (m ? { ...m, user: r.user } : m)),
  })
}

export function useDeleteAccount() {
  const switchTo = useSwitchUser()
  return useMutation({
    mutationFn: (body: { password: string }) => api<void>('/auth/me', { method: 'DELETE', body }),
    onSuccess: () => switchTo(null),
  })
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (body: { current: string; next: string }) => api<void>('/auth/password', { method: 'POST', body }),
  })
}

export const PASSWORD_MIN = 8

/** Only same-site paths are followed after signing in (never another website). */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/'
}
