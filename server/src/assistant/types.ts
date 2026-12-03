import type { Category, Pace } from '../planner/types.js'
import type { PastClimate } from '../planner/climate.js'

/** What the assistant has understood about the trip so far. Every field may still be unknown. */
export type Brief = {
  countryCode: string | null
  cities: string[]
  startDate: string | null
  endDate: string | null
  days: number | null
  travellers: number | null
  budget: number | null
  currency: string | null
  interests: Category[]
  avoid: Category[]
  keywords: string[]
  popularity: 'famous' | 'balanced' | 'offbeat' | null
  climate: 'cooler' | 'warmer' | null
  pace: Pace | null
  foodFocus: boolean
  notes: string | null
}

export const emptyBrief = (): Brief => ({
  countryCode: null,
  cities: [],
  startDate: null,
  endDate: null,
  days: null,
  travellers: null,
  budget: null,
  currency: null,
  interests: [],
  avoid: [],
  keywords: [],
  popularity: null,
  climate: null,
  pace: null,
  foodFocus: false,
  notes: null,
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

export type ConversationState = { brief: Brief; planId: string | null; suggestions: CitySuggestion[] }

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
  chosen_cities?: string[]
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
