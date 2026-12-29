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
  /** Local "HH:MM" of landing on the first day / of the flight home on the last day, when known. */
  arriveAt?: string | null
  leaveAt?: string | null
  /** Without times the first and last days are half days; "full" when the traveller arrives the day before / leaves late. */
  edgeDays?: 'half' | 'full'
  origin?: string | null
  avoidPlaces?: string[]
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
  travelMode?: 'walk' | 'drive' | 'transit'
  travelSource?: 'routed' | 'estimated'
}
export type MealItem = { kind: 'meal'; meal: 'lunch' | 'dinner'; start: string; end: string; suggestionId: string | null; suggestionKm: number | null }
/** `free` = an afternoon left open on purpose. */
export type RestItem = { kind: 'rest'; start: string; end: string; free?: boolean }
export type Transfer = { fromName: string; toName: string; minutes: number; km: number; mode: 'drive' | 'flight' | 'train'; source: 'routed' | 'estimated'; long?: boolean; winter?: boolean; rail?: boolean }
/** `edge`: landing at the start / going home at the end of the trip; `timeKnown`: the traveller gave the time. */
export type TransferItem = Transfer & { kind: 'transfer'; start: string; end: string; edge?: 'arrive' | 'leave'; timeKnown?: boolean; flightDay?: boolean }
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
  | 'heat'
  | 'closed_then'
  | 'too_far'
export type PlanWarning = 'forecast_partial' | 'forecast_none' | 'forecast_failed' | 'few_candidates' | 'no_candidates'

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
  holiday?: string
  cold?: boolean
  climate?: { minC: number; maxC: number; wetDayShare: number; years: number[] }
}

/** A real place to stay near a city's centre (asked for in the chat); not booked, price unknown. */
export type StaySuggestion = {
  dayIndex: number
  nights: number
  name: string
  latlng: [number, number]
  address: string | null
  phone: string | null
  website: string | null
  stars: number | null
  osmUrl: string | null
  alternatives: Array<{ name: string; address: string | null; website: string | null }>
}

/** One item of the "before you go" check (server: planner/checks.ts). */
export type PlanCheck = {
  level: 'fail' | 'verify'
  kind: 'closed_then' | 'long_transfer' | 'winter_drive' | 'season_unknown' | 'dark_outdoor' | 'holiday' | 'flight_time' | 'empty_city' | 'no_hours' | 'after_closing'
  day: number | null
  date?: string
  names?: Array<{ zh: string | null; en: string | null }>
  ids?: string[]
  from?: string
  to?: string
  km?: number
  minutes?: number
  holiday?: string
  winter?: boolean
  total?: number
}

export type PlanView = {
  id: string
  engine: { id: string; version: number; kind: 'rule-based' }
  input: PlanInput
  plan: { engine: { id: string; version: number }; days: PlanDay[]; warnings: PlanWarning[]; bufferMin: number; stays?: StaySuggestion[] }
  places: Record<string, Place>
  alternatives: string[]
  candidateCount: number
  checks?: PlanCheck[]
  tripId: string | null
  createdAt: string
  updatedAt: string
}

export type PlanSummary = { id: string; destination: string; startDate: string; endDate: string; pace: Pace; tripId: string | null; createdAt: string }

export const visitIds = (day: PlanDay) => day.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => i.candidateId)
