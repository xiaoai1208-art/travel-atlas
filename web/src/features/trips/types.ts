export type Provenance = 'verified' | 'estimated' | 'user' | 'unavailable'
export type TransportMode = 'walk' | 'drive' | 'bike' | 'transit' | 'taxi' | 'flight' | 'other'
export const transportModes: TransportMode[] = ['walk', 'transit', 'drive', 'taxi', 'bike', 'flight', 'other']

export type Trip = {
  id: string
  name: string
  destinationName: string
  countryCode: string | null
  cityName: string | null
  latlng: [number, number] | null
  startDate: string
  endDate: string
  travellers: number
  budget: number | null
  currency: string
  notes: string
  status: 'planning' | 'ongoing' | 'completed'
  createdAt: string
  updatedAt: string
}

/** role: my role on the trip; memberCount: how many people share it. */
export type TripSummary = Trip & { dayCount: number; activityCount: number; memberCount: number; role?: 'owner' | 'editor' | 'viewer' }

export type Activity = {
  id: string
  dayId: string
  position: number
  startTime: string | null
  title: string
  placeId: string | null
  placeName: string | null
  address: string | null
  description: string
  imageUrl: string | null
  imageAttribution: string | null
  latlng: [number, number] | null
  durationMin: number | null
  durationProvenance: Provenance
  transportMode: TransportMode | null
  cost: number | null
  costCurrency: string | null
  costProvenance: Provenance
  notes: string
  sourceProvider: string | null
  sourceUrl: string | null
  externalId: string | null
  createdAt: string
  updatedAt: string
}

export type TripDay = { id: string; tripId: string; dayIndex: number; date: string; notes: string; activities: Activity[] }
export type TripDetail = Trip & { days: TripDay[] }

export type TripInput = {
  name: string
  destinationName: string
  countryCode: string | null
  cityName: string | null
  latlng: [number, number] | null
  startDate: string
  endDate: string
  travellers: number
  budget: number | null
  currency: string
  notes?: string
}

export type ActivityInput = Partial<Omit<Activity, 'id' | 'dayId' | 'position' | 'createdAt' | 'updatedAt'>> & { title?: string }
