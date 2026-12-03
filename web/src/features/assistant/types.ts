/** Mirrors server/src/assistant/types.ts */
export type PastClimate = { years: number[]; avgMaxC: number; avgMinC: number; wetDayShare: number; source: string }

export type CitySuggestion = {
  name: string
  displayName: string
  countryCode: string | null
  latlng: [number, number]
  wikidataId: string | null
  population: number | null
  climate: PastClimate | null
  reason: string | null
}

export type PlanCardDay = {
  date: string
  city: string | null
  places: string[]
  meals: string[]
  rainy: boolean
  transfer?: { from: string; to: string; mode: 'drive' | 'flight'; minutes: number; km: number } | null
  daylight?: { hours: number } | 'polar_night' | 'midnight_sun' | null
}

export type Card =
  | { type: 'cities'; cities: CitySuggestion[]; dates: { start: string; end: string } | null }
  | { type: 'plan'; planId: string; title: string; days: PlanCardDay[]; warnings: string[] }

export type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; createdAt: string; cards?: Card[]; error?: boolean; detail?: string }

export type Conversation = { id: string; title: string; messages: ChatMessage[]; createdAt: string; updatedAt: string; state: { planId: string | null } }

export type ConversationSummary = { id: string; title: string; createdAt: string; updatedAt: string }

export type AssistantStatus = { configured: boolean; provider: string | null; model: string | null; usageToday: { calls: number; errors: number } | null }
