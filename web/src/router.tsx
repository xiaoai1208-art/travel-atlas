import { createBrowserRouter } from 'react-router'
import { BookOpen, Camera, FileText, ListChecks, Wallet, WandSparkles } from 'lucide-react'
import { AppLayout } from './components/layout/AppLayout'
import { HomePage } from './pages/HomePage'
import { ExplorePage } from './pages/ExplorePage'
import { CountryPage } from './pages/CountryPage'
import { DataPage } from './pages/DataPage'
import { TripsPage } from './pages/TripsPage'
import { TripEditPage, TripNewPage } from './pages/TripFormPage'
import { TripWorkspacePage } from './pages/TripWorkspacePage'
import { ImageLabPage } from './pages/ImageLabPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PlaceholderPage } from './pages/PlaceholderPage'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'explore', element: <ExplorePage /> },
      { path: 'explore/country/:code', element: <CountryPage /> },
      { path: 'trips', element: <TripsPage /> },
      { path: 'trips/new', element: <TripNewPage /> },
      { path: 'trips/:id', element: <TripWorkspacePage /> },
      { path: 'trips/:id/edit', element: <TripEditPage /> },
      { path: 'planner', element: <PlaceholderPage title="nav.planner" description="planner.description" icon={<WandSparkles />} phase={4} /> },
      { path: 'guides', element: <PlaceholderPage title="nav.guides" description="guides.description" icon={<BookOpen />} phase={3} /> },
      { path: 'budget', element: <PlaceholderPage title="nav.budget" description="budget.description" icon={<Wallet />} phase={6} /> },
      { path: 'checklist', element: <PlaceholderPage title="nav.checklist" description="checklist.description" icon={<ListChecks />} phase={4} /> },
      { path: 'memories', element: <PlaceholderPage title="nav.memories" description="memories.description" icon={<Camera />} phase={8} /> },
      { path: 'handbook', element: <PlaceholderPage title="nav.handbook" description="handbook.description" icon={<FileText />} phase={7} /> },
      { path: 'data', element: <DataPage /> },
      // Development-only test bench for image display.
      ...(import.meta.env.DEV ? [{ path: 'dev/images', element: <ImageLabPage /> }] : []),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
