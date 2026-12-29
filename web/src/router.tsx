import { createBrowserRouter } from 'react-router'
import { AppLayout } from './components/layout/AppLayout'
import { HomePage } from './pages/HomePage'
import { ExplorePage } from './pages/ExplorePage'
import { CountryPage } from './pages/CountryPage'
import { PlacePage } from './pages/PlacePage'
import { DataPage } from './pages/DataPage'
import { TripsPage } from './pages/TripsPage'
import { TripEditPage, TripNewPage } from './pages/TripFormPage'
import { TripWorkspacePage } from './pages/TripWorkspacePage'
import { TripHandbookPage } from './pages/TripHandbookPage'
import { TripMemoryBookPage } from './pages/TripMemoryBookPage'
import { ImageLabPage } from './pages/ImageLabPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { QaRunPage } from './pages/QaRunPage'
import { DecorPreviewPage } from './pages/DecorPreviewPage'
import { AdminOnly } from './features/auth/RequireAuth'
import { DesignPreviewPage } from './pages/DesignPreviewPage'
import { HatPreviewPage } from './pages/HatPreviewPage'
import { PlannerPage } from './pages/PlannerPage'
import { BudgetPage } from './pages/BudgetPage'
import { ChecklistPage } from './pages/ChecklistPage'
import { MemoriesPage } from './pages/MemoriesPage'
import { GuidesPage } from './pages/GuidesPage'
import { GuidePage } from './pages/GuidePage'
import { HandbooksPage } from './pages/HandbooksPage'
import { PlanPage } from './pages/PlanPage'
import { ForgotPasswordPage, LoginPage, ResetPasswordPage, SignupPage } from './pages/AuthPages'
import { AccountPage } from './pages/AccountPage'
import { InvitePage } from './pages/InvitePage'
import { RequireAuth } from './features/auth/RequireAuth'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      // Open to everyone: the home page (a welcome page when signed out), signing in and invite links.
      { index: true, element: <HomePage /> },
      { path: 'login', element: <LoginPage /> },
      { path: 'signup', element: <SignupPage /> },
      { path: 'forgot-password', element: <ForgotPasswordPage /> },
      { path: 'reset-password/:token', element: <ResetPasswordPage /> },
      { path: 'invite/:token', element: <InvitePage /> },
      // Design previews (all AI-input decorations, every hat, the design sheet): only in development.
      ...(import.meta.env.DEV
        ? [
            // …and only for the admin (testers on the dev server see "not found").
            { path: 'decor-preview', element: <AdminOnly fallback={<NotFoundPage />}><DecorPreviewPage /></AdminOnly> },
            { path: 'hat-preview', element: <AdminOnly fallback={<NotFoundPage />}><HatPreviewPage /></AdminOnly> },
            { path: 'design-preview', element: <AdminOnly fallback={<NotFoundPage />}><DesignPreviewPage /></AdminOnly> },

          ]
        : []),
      // Everything else needs an account.
      {
        element: <RequireAuth />,
        children: [
          // The QA scenarios as a regression run against the real assistant: development only, for whoever
          // tests (it uses the signed-in account's assistant).
          ...(import.meta.env.DEV ? [{ path: 'qa-run', element: <QaRunPage /> }] : []),
          { path: 'explore', element: <ExplorePage /> },
          { path: 'explore/country/:code', element: <CountryPage /> },
          { path: 'explore/place/:osmType/:osmId', element: <PlacePage /> },
          { path: 'trips', element: <TripsPage /> },
          { path: 'trips/new', element: <TripNewPage /> },
          { path: 'trips/:id', element: <TripWorkspacePage /> },
          { path: 'trips/:id/edit', element: <TripEditPage /> },
          { path: 'trips/:id/handbook', element: <TripHandbookPage /> },
          { path: 'trips/:id/memory-book', element: <TripMemoryBookPage /> },
          { path: 'planner', element: <PlannerPage /> },
          { path: 'planner/:id', element: <PlanPage /> },
          { path: 'guides', element: <GuidesPage /> },
          { path: 'guides/:code', element: <GuidePage /> },
          { path: 'budget', element: <BudgetPage /> },
          { path: 'checklist', element: <ChecklistPage /> },
          { path: 'memories', element: <MemoriesPage /> },
          { path: 'handbook', element: <HandbooksPage /> },
          { path: 'data', element: <DataPage /> },
          { path: 'account', element: <AccountPage /> },
        ],
      },
      // Development-only test bench for image display.
      ...(import.meta.env.DEV ? [{ path: 'dev/images', element: <ImageLabPage /> }] : []),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
