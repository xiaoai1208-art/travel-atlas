/**
 * Shared planner types. The engine is pure (no I/O): it receives candidate places and
 * returns a plan, so another engine (for example an optional AI model) can be added later
 * behind the same PlanningEngine interface without touching data fetching, storage or UI.
 */

export const CATEGORIES = ['history', 'nature', 'shopping', 'food', 'architecture', 'museums', 'family', 'relaxation', 'adventure'] as const
export type Category = (typeof CATEGORIES)[number]
export type Pace = 'relaxed' | 'moderate' | 'intensive'

export type CandidateImage = {
  file: string
  url: string
  author: string | null
  licence: string | null
  licenceUrl: string | null
  sourceUrl: string
  /** Set when the item had no photo of its own (see services/photoFill.ts). */
  via?: 'depicts' | 'category' | 'search' | 'nearby'
  distanceM?: number
}

/** A real place (from Wikidata) the planner may use. */
export type Candidate = {
  id: string // Wikidata QID
  name: { zh: string | null; en: string | null }
  description: { zh: string | null; en: string | null }
  latlng: [number, number]
  categories: Category[]
  typeIds: string[]
  /** Mostly indoors (museums, malls, aquariums…) — preferred on rainy days. */
  indoor: boolean
  /** Restaurants, food courts, night markets — used only for meal suggestions. */
  mealOnly: boolean
  /** Wikipedia language editions — a measure of how well-known the place is. */
  sitelinks: number
  whs: boolean
  website: string | null
  address: string | null
  wikipedia: { zh: string | null; en: string | null }
  sourceUrl: string
  image: CandidateImage | null
  /** Rule-of-thumb visit length for this type of place. Always shown as an estimate. */
  visitMin: number
  distanceFromCentreKm: number
  /** Which city of a multi-city trip this place belongs to. */
  segment?: number
  /** Where the place comes from (default Wikidata). Restaurants can come from Geoapify / OpenStreetMap. */
  source?: 'wikidata' | 'geoapify'
  /** OpenStreetMap opening_hours as recorded (may be out of date). */
  openingHours?: string | null
  cuisine?: string[]
  brand?: string | null
  phone?: string | null
}

export type DayWeather = {
  weatherCode: number
  maxC: number
  minC: number
  precipitationProbability: number | null
}

export type PlanInput = {
  destination: {
    name: string
    /** English / local Latin-script name, used when a multi-city name would otherwise mix scripts. */
    nameEn?: string | null
    displayName: string
    countryCode: string | null
    latlng: [number, number]
    radiusKm: number
    osmUrl: string | null
    wikidataId: string | null
  }
  startDate: string
  endDate: string
  travellers: number
  budget: number | null
  currency: string
  preferences: Category[]
  keywords: string[]
  pace: Pace
  /** Categories the traveller does not want. */
  avoid?: Category[]
  /** famous = the best-known sights; offbeat = lesser-known but still notable places. */
  popularity?: 'famous' | 'balanced' | 'offbeat'
  /** Places the assistant picked from the real candidate list to make sure they are included. */
  boostIds?: string[]
  /** Multi-city trips: consecutive date ranges, one destination each. */
  segments?: Array<{ destination: PlanInput['destination']; startDate: string; endDate: string }>
  /** Set by the service for one city's sub-plan: the transfer that opens its first day. */
  transferIn?: Transfer | null
}

export type VisitItem = {
  kind: 'visit'
  candidateId: string
  start: string
  end: string
  visitMin: number
  /** Straight-line distance from the previous stop; null for the first stop. Not a travel time. */
  legKm: number | null
  /** Getting here from the previous stop: minutes and mode; 'routed' = from the road network (Geoapify), 'estimated' = from distance. */
  travelMin?: number | null
  travelMode?: 'walk' | 'drive'
  travelSource?: 'routed' | 'estimated'
  /** A long visit (theme park, national park) that spans lunchtime — eat there. */
  includesLunch?: boolean
}
export type MealItem = {
  kind: 'meal'
  meal: 'lunch' | 'dinner'
  start: string
  end: string
  /** A real food place near the previous stop, when one is known. */
  suggestionId: string | null
  suggestionKm: number | null
}
export type RestItem = { kind: 'rest'; start: string; end: string }
/** Getting from the previous city to this one, at the start of the first day there. */
export type Transfer = {
  fromName: string
  toName: string
  minutes: number
  km: number
  /** 'flight' when the cities are too far apart to drive (or no road exists): no time is guessed. */
  mode: 'drive' | 'flight'
  /** 'routed' = Geoapify road route; 'estimated' = from straight-line distance. */
  source: 'routed' | 'estimated'
}
export type TransferItem = Transfer & { kind: 'transfer'; start: string; end: string }
export type PlanItem = VisitItem | MealItem | RestItem | TransferItem

/** Sunrise / sunset in local time ("HH:MM"), or a polar day / night. */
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

export type PlanDay = {
  date: string
  items: PlanItem[]
  weather: DayWeather | null
  rainy: boolean
  totalKm: number
  warnings: DayWarning[]
  /** Index into input.segments for multi-city trips. */
  segment?: number
  /** Daylight for this date at the destination (computed, not forecast); null when the time zone is unknown. */
  sun?: DaySun | null
  /** The drive / flight from the previous city, on the first day in a new city. */
  transfer?: Transfer | null
}

export type PlanWarning = 'forecast_partial' | 'forecast_none' | 'few_candidates' | 'no_candidates'

export type Plan = {
  engine: { id: string; version: number }
  days: PlanDay[]
  warnings: PlanWarning[]
  /** Minutes reserved between stops for moving around — a planning margin, not a travel-time estimate. */
  bufferMin: number
}

export type Weather = { byDate: Record<string, DayWeather>; forecastUntil: string | null; utcOffsetSec?: number | null }

export interface PlanningEngine {
  readonly id: string
  readonly version: number
  plan(input: PlanInput, candidates: Candidate[], weather: Weather): Plan
  regenerateDay(input: PlanInput, candidates: Candidate[], plan: Plan, dayIndex: number, variant: number): Plan
  /** Re-time days after a manual edit (new order / removed / added visits). */
  reschedule(input: PlanInput, candidates: Candidate[], plan: Plan, visitsByDay: string[][], travel?: TravelLookup): Plan
}

/** Road travel between two candidates (by id), when known: driving minutes and road kilometres. */
export type TravelLookup = (fromId: string, toId: string) => { min: number; km: number } | null
