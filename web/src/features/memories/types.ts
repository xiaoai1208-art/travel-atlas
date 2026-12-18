export type Photo = {
  id: string
  tripId: string | null
  memoryId: string | null
  url: string
  fileName: string
  mime: string
  bytes: number
  width: number | null
  height: number | null
  caption: string
  takenAt: string | null
  createdAt: string
}

export type Memory = {
  id: string
  tripId: string | null
  title: string
  date: string | null
  body: string
  rating: number | null
  photos: Photo[]
  createdAt: string
  updatedAt: string
}

export type ArchiveTrip = {
  id: string
  name: string
  destinationName: string
  countryCode: string | null
  countryCodes?: string[]
  startDate: string
  endDate: string
  days: number
  activities: number
  finished: boolean
  memories: number
  photos: number
  cover: string | null
  spent: number
  currency: string
}

export type Archive = {
  stats: { tripsFinished: number; tripsUpcoming: number; countries: number; daysTravelled: number; memories: number; photos: number }
  countries: Array<{ code: string; trips: number; lastVisit: string | null; manual: boolean }>
  trips: ArchiveTrip[]
  manual: string[]
}

export const MAX_FILES = 6
export const MAX_BYTES = 15 * 1024 * 1024
export const ACCEPT = 'image/jpeg,image/png,image/gif,image/webp'
