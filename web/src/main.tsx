import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { applyTheme, followSystemTheme } from './lib/theme'
import { RouterProvider } from 'react-router'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ME_KEY } from './features/auth/queries'
import type { Me } from './features/auth/queries'
import { I18nProvider } from './i18n/I18nProvider'
import { ApiError } from './lib/api'
import { router } from './router'
import 'flag-icons/css/flag-icons.min.css'
import './styles/index.css'

/** A 401 anywhere means the session ended (expired, or signed out elsewhere): show the sign-in page. */
function onAuthError(err: unknown) {
  if (err instanceof ApiError && err.status === 401 && err.code === 'unauthenticated') {
    queryClient.setQueryData<Me>(ME_KEY, (m) => (m && m.user ? { ...m, user: null } : m))
  }
}

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: onAuthError }),
  mutationCache: new MutationCache({ onError: onAuthError }),
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      // Retry transient failures once; never retry client errors (4xx).
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 1,
    },
  },
})

applyTheme()
followSystemTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
)
