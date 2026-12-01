import { createBrowserRouter } from 'react-router'
import { BookOpen, FileText } from 'lucide-react'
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
import { ImageLabPage } from './pages/ImageLabPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { PlannerPage } from './pages/PlannerPage'
import { BudgetPage } from './pages/BudgetPage'
import { ChecklistPage } from './pages/ChecklistPage'
import { MemoriesPage } from './pages/MemoriesPage'
import { PlanPage } from './pages/PlanPage'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'explore', element: <ExplorePage /> },
      { path: 'explore/country/:code', element: <CountryPage /> },
      { path: 'explore/place/:osmType/:osmId', element: <PlacePage /> },
      { path: 'trips', element: <TripsPage /> },
      { path: 'trips/new', element: <TripNewPage /> },
      { path: 'trips/:id', element: <TripWorkspacePage /> },
      { path: 'trips/:id/edit', element: <TripEditPage /> },
      { path: 'trips/:id/handbook', element: <TripHandbookPage /> },
      { path: 'planner', element: <PlannerPage /> },
      { path: 'planner/:id', element: <PlanPage /> },
      { path: 'guides', element: <PlaceholderPage title="nav.guides" description="guides.description" icon={<BookOpen />} phase={3} /> },
      { path: 'budget', element: <BudgetPage /> },
      { path: 'checklist', element: <ChecklistPage /> },
      { path: 'memories', element: <MemoriesPage /> },
      { path: 'handbook', element: <PlaceholderPage title="nav.handbook" description="handbook.description" icon={<FileText />} phase={7} /> },
      { path: 'data', element: <DataPage /> },
      // Development-only test bench for image display.
      ...(import.meta.env.DEV ? [{ path: 'dev/images', element: <ImageLabPage /> }] : []),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
