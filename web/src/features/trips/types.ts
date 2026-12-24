export type Provenance = 'verified' | 'estimated' | 'user' | 'unavailable'
export type TransportMode = 'walk' | 'drive' | 'bike' | 'transit' | 'taxi' | 'flight' | 'other'
export const transportModes: TransportMode[] = ['walk', 'transit', 'drive', 'taxi', 'bike', 'flight', 'other']

/** The app's own text in the other language, kept until the traveller edits it. */
export type AltText = { lang: 'zh' | 'en'; title?: string; info?: string; notes?: string; placeName?: string | null; description?: string }

export type Trip = {
  /** The app's trip notes in the other language. */
  notesAlt?: AltText | null
  id: string
  name: string
  destinationName: string
  countryCode: string | null
  /** Every country of the trip, main one first (Tokyo then Seoul → ["JP", "KR"]). */
  countryCodes: string[]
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
  /** What the app wrote (opening hours, phone, travel time): read-only, apart from the traveller's notes. */
  info: string
  /** Stays only: nights from this day (check-out that many days later). */
  nights: number | null
  /** The title and app text in the other language (planner trips). */
  alt?: AltText | null
  /** Parked here by a shorter trip: the day (0-based) it came from. */
  movedFrom?: number | null
  sourceProvider: string | null
  sourceUrl: string | null
  externalId: string | null
  createdAt: string
  updatedAt: string
}

export type TripDay = { id: string; tripId: string; dayIndex: number; date: string; notes: string; notesAlt?: AltText | null; activities: Activity[] }
export type TripDetail = Trip & { days: TripDay[] }

export type TripInput = {
  name: string
  destinationName: string
  countryCode: string | null
  countryCodes?: string[]
  cityName: string | null
  latlng: [number, number] | null
  startDate: string
  endDate: string
  travellers: number
  budget: number | null
  currency: string
  notes?: string
  status?: 'planning' | 'ongoing' | 'completed'
}

export type ActivityInput = Partial<Omit<Activity, 'id' | 'dayId' | 'position' | 'createdAt' | 'updatedAt'>> & { title?: string }

/** How to get from one place of a day to the next (server: services/directions.ts). */
export type WalkStep = { kind: 'walk'; meters: number; min: number }
export type RideStep = {
  kind: 'ride'
  mode: 'subway' | 'rail' | 'tram' | 'bus' | 'ferry' | 'cable' | 'other'
  line: string
  code: string | null
  color: string | null
  headsign: string | null
  from: string
  to: string
  stops: number
  min: number
}
export type LegDirections = {
  km: number
  walk: { meters: number; min: number; estimated?: boolean } | null
  transit: { min: number; transfers: number; steps: Array<WalkStep | RideStep> } | null
  transitStatus: 'ok' | 'none' | 'error' | 'off'
  drive: { km: number; min: number } | null
  pick: 'walk' | 'transit' | 'taxi'
  why: 'near' | 'faster' | 'similar' | 'no_transit' | 'far' | 'no_lookup'
  timetableDate: string | null
}
/** fromId / toId null = the stay. */
export type DayLeg = { fromId: string | null; toId: string | null; fromName: string; toName: string; dir: LegDirections }
