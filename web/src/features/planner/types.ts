/** Mirrors server/src/planner/types.ts and the planner API. */
export const CATEGORIES = ['history', 'nature', 'shopping', 'food', 'architecture', 'museums', 'family', 'relaxation', 'adventure'] as const
export type Category = (typeof CATEGORIES)[number]
export type Pace = 'relaxed' | 'moderate' | 'intensive'

export type CityResult = {
  name: string
  displayName: string
  countryCode: string | null
  latlng: [number, number]
  radiusKm: number
  osmUrl: string | null
  wikidataId: string | null
  placeType?: string
}

export type Destination = Omit<CityResult, 'placeType'>

export type PlanInput = {
  destination: Destination
  startDate: string
  endDate: string
  travellers: number
  budget: number | null
  currency: string
  preferences: Category[]
  keywords: string[]
  pace: Pace
  avoid?: Category[]
  popularity?: 'famous' | 'balanced' | 'offbeat'
  segments?: Array<{ destination: Destination; startDate: string; endDate: string }>
}

export type PlaceImage = { file: string; url: string; author: string | null; licence: string | null; licenceUrl: string | null; sourceUrl: string; via?: 'depicts' | 'category' | 'search' | 'nearby'; distanceM?: number }

export type Place = {
  id: string
  name: { zh: string | null; en: string | null }
  description: { zh: string | null; en: string | null }
  latlng: [number, number]
  categories: Category[]
  typeIds: string[]
  indoor: boolean
  mealOnly: boolean
  sitelinks: number
  whs: boolean
  website: string | null
  address: string | null
  wikipedia: { zh: string | null; en: string | null }
  sourceUrl: string
  image: PlaceImage | null
  visitMin: number
  distanceFromCentreKm: number
  /** Restaurants may come from OpenStreetMap via Geoapify. */
  source?: 'wikidata' | 'geoapify'
  openingHours?: string | null
  cuisine?: string[]
  brand?: string | null
  phone?: string | null
}

export type VisitItem = {
  kind: 'visit'
  candidateId: string
  start: string
  end: string
  visitMin: number
  legKm: number | null
  includesLunch?: boolean
  /** Getting here from the previous stop ('routed' = road network via Geoapify, 'estimated' = from distance). */
  travelMin?: number | null
  travelMode?: 'walk' | 'drive'
  travelSource?: 'routed' | 'estimated'
}
export type MealItem = { kind: 'meal'; meal: 'lunch' | 'dinner'; start: string; end: string; suggestionId: string | null; suggestionKm: number | null }
export type RestItem = { kind: 'rest'; start: string; end: string }
export type Transfer = { fromName: string; toName: string; minutes: number; km: number; mode: 'drive' | 'flight'; source: 'routed' | 'estimated' }
export type TransferItem = Transfer & { kind: 'transfer'; start: string; end: string }
export type PlanItem = VisitItem | MealItem | RestItem | TransferItem
export type DaySun = { rise: string; set: string } | 'polar_night' | 'midnight_sun'

export type DayWarning =
  | 'long_distance'
  | 'rain_outdoor'
  | 'trimmed'
  | 'museum_late'
  | 'few_places'
  | 'late_finish'
  | 'city_transfer'
  | 'after_dark'
  | 'empty_city'
export type PlanWarning = 'forecast_partial' | 'forecast_none' | 'few_candidates' | 'no_candidates'

export type PlanDay = {
  date: string
  items: PlanItem[]
  weather: { weatherCode: number; maxC: number; minC: number; precipitationProbability: number | null } | null
  rainy: boolean
  totalKm: number
  warnings: DayWarning[]
  segment?: number
  sun?: DaySun | null
  transfer?: Transfer | null
}

export type PlanView = {
  id: string
  engine: { id: string; version: number; kind: 'rule-based' }
  input: PlanInput
  plan: { engine: { id: string; version: number }; days: PlanDay[]; warnings: PlanWarning[]; bufferMin: number }
  places: Record<string, Place>
  alternatives: string[]
  candidateCount: number
  tripId: string | null
  createdAt: string
  updatedAt: string
}

export type PlanSummary = { id: string; destination: string; startDate: string; endDate: string; pace: Pace; tripId: string | null; createdAt: string }

export const visitIds = (day: PlanDay) => day.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => i.candidateId)
