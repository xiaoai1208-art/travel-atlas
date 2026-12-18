import type { Category, Pace } from '../planner/types.js'
import type { PastClimate } from '../planner/climate.js'

/** One city of the trip, in visiting order. A trip may cross borders (Tokyo, then Seoul). */
export type CityStop = {
  name: string
  /** The city's own country (ISO 3166-1 alpha-2), so a city abroad is looked up in the right country. */
  countryCode: string | null
  /** Nights / days the traveller wants there, when they said so. */
  days: number | null
}

/** What the assistant has understood about the trip so far. Every field may still be unknown. */
export type Brief = {
  /** The first (main) country; each city carries its own. */
  countryCode: string | null
  cities: CityStop[]
  startDate: string | null
  endDate: string | null
  days: number | null
  travellers: number | null
  /** The amount as the traveller said it; see budgetBasis. */
  budget: number | null
  /** Whether `budget` is for each person or for the whole group (null: not said, treated as the whole group). */
  budgetBasis: 'per_person' | 'total' | null
  currency: string | null
  interests: Category[]
  avoid: Category[]
  keywords: string[]
  popularity: 'famous' | 'balanced' | 'offbeat' | null
  climate: 'cooler' | 'warmer' | null
  pace: Pace | null
  foodFocus: boolean
  notes: string | null
  /** Where the traveller flies from ("Kuala Lumpur"). */
  origin: string | null
  /** Local "HH:MM" of landing on day 1 / of the flight home on the last day, when known. */
  arriveAt: string | null
  leaveAt: string | null
  /** "full" when the first and last days are whole days (arriving the night before, leaving late). */
  edgeDays: 'half' | 'full' | null
  /** Places the traveller does not want to visit (as they named them). */
  avoidPlaces: string[]
}

export const emptyBrief = (): Brief => ({
  countryCode: null,
  cities: [],
  startDate: null,
  endDate: null,
  days: null,
  travellers: null,
  budget: null,
  budgetBasis: null,
  currency: null,
  interests: [],
  avoid: [],
  keywords: [],
  popularity: null,
  climate: null,
  pace: null,
  foodFocus: false,
  notes: null,
  origin: null,
  arriveAt: null,
  leaveAt: null,
  edgeDays: null,
  avoidPlaces: [],
})

export type CitySuggestion = {
  name: string
  /** English / local Latin-script name (see joinNames). */
  nameEn?: string | null
  displayName: string
  countryCode: string | null
  latlng: [number, number]
  radiusKm: number
  osmUrl: string | null
  wikidataId: string | null
  population: number | null
  /** Observed weather on the same dates in recent years (null when dates are unknown). */
  climate: PastClimate | null
  /** The assistant's reason for recommending it (AI text, general knowledge). */
  reason: string | null
}

export type PlanCardDay = {
  date: string
  city: string | null
  places: string[]
  meals: string[]
  rainy: boolean
  /** Arriving from the previous city: "drive" with minutes (routed or estimated), or "flight" (no time guessed). */
  transfer?: { from: string; to: string; mode: 'drive' | 'flight'; minutes: number; km: number } | null
  /** Hours between sunrise and sunset when shorter than 10 h, or a polar day / night. */
  daylight?: { hours: number } | 'polar_night' | 'midnight_sun' | null
}

export type Card =
  | { type: 'cities'; cities: CitySuggestion[]; dates: { start: string; end: string } | null }
  | { type: 'plan'; planId: string; title: string; days: PlanCardDay[]; warnings: string[] }

export type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: string
  cards?: Card[]
  /** The assistant could not finish this turn (e.g. rate limit); the text explains why. */
  error?: boolean
  /** Technical detail for a failed turn (provider message), shown folded in the UI. */
  detail?: string
}

/** `askedLogistics`: the assistant has asked once where they fly from, flight times and pace (never twice). */
export type ConversationState = { brief: Brief; planId: string | null; suggestions: CitySuggestion[]; askedLogistics?: boolean }

export type Conversation = {
  id: string
  title: string
  state: ConversationState
  messages: ChatMessage[]
  createdAt: string
  updatedAt: string
}

/** What the model returns when it reads a new user message. */
export type Understanding = {
  brief: Partial<Brief>
  action: 'ask' | 'suggest_cities' | 'plan' | 'modify' | 'answer'
  consider_cities?: string[]
  chosen_cities?: Array<string | Partial<CityStop>>
  modify?: {
    op: 'regenerate_day' | 'remove_place' | 'replan' | ''
    day?: number | null
    place?: string | null
    interests?: Category[]
    keywords?: string[]
    avoid?: Category[]
    popularity?: Brief['popularity'] | ''
  } | null
  reply: string
}
