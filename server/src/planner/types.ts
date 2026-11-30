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
}

export type VisitItem = {
  kind: 'visit'
  candidateId: string
  start: string
  end: string
  visitMin: number
  /** Straight-line distance from the previous stop; null for the first stop. Not a travel time. */
  legKm: number | null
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
export type PlanItem = VisitItem | MealItem | RestItem

export type DayWarning = 'long_distance' | 'rain_outdoor' | 'trimmed' | 'museum_late' | 'few_places' | 'late_finish'

export type PlanDay = {
  date: string
  items: PlanItem[]
  weather: DayWeather | null
  rainy: boolean
  totalKm: number
  warnings: DayWarning[]
}

export type PlanWarning = 'forecast_partial' | 'forecast_none' | 'few_candidates' | 'no_candidates'

export type Plan = {
  engine: { id: string; version: number }
  days: PlanDay[]
  warnings: PlanWarning[]
  /** Minutes reserved between stops for moving around — a planning margin, not a travel-time estimate. */
  bufferMin: number
}

export type Weather = { byDate: Record<string, DayWeather>; forecastUntil: string | null }

export interface PlanningEngine {
  readonly id: string
  readonly version: number
  plan(input: PlanInput, candidates: Candidate[], weather: Weather): Plan
  regenerateDay(input: PlanInput, candidates: Candidate[], plan: Plan, dayIndex: number, variant: number): Plan
  /** Re-time days after a manual edit (new order / removed / added visits). */
  reschedule(input: PlanInput, candidates: Candidate[], plan: Plan, visitsByDay: string[][]): Plan
}
