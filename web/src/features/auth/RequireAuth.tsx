import { Navigate, Outlet, useLocation } from 'react-router'
import type { ReactNode } from 'react'
import { LoadingState, ErrorState } from '../../components/ui/States'
import { Container } from '../../components/layout/Container'
import { useMe } from './queries'

/** Pages inside need an account; anyone else is sent to sign in and comes back here afterwards. */
export function RequireAuth() {
  const me = useMe()
  const { pathname, search } = useLocation()
  if (me.isPending) {
    return (
      <Container className="py-16">
        <LoadingState />
      </Container>
    )
  }
  if (me.isError) {
    return (
      <Container className="py-16">
        <ErrorState message={me.error.message} onRetry={() => me.refetch()} />
      </Container>
    )
  }
  if (!me.data.user) return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />
  return <Outlet />
}

/** Content only the administrator (the first account) sees. */
export function AdminOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const me = useMe()
  return <>{me.data?.user?.isAdmin ? children : fallback}</>
}
