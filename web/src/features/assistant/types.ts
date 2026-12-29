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
  transfer?: { from: string; to: string; mode: 'drive' | 'flight' | 'train'; minutes: number; km: number; rail?: boolean } | null
  flight?: 'out' | 'home'
  holiday?: boolean
  daylight?: { hours: number } | 'polar_night' | 'midnight_sun' | null
  extras?: string[]
  aurora?: boolean
}

export type TimeNote =
  | { kind: 'date_past'; said: string; assumed: string }
  | { kind: 'long_haul'; from: string; to: string; km: number; hours: number }
  | { kind: 'holiday'; country: string; dates: string[]; names: string[] }
  | { kind: 'transfer_holiday'; date: string; holiday: string }
  | { kind: 'polar_night'; city: string; from: string; to: string }
  | { kind: 'short_daylight'; city: string; hours: number }
  | { kind: 'midnight_sun'; city: string }
  | { kind: 'aurora'; city: string; chance: 'good' | 'sometimes' | 'rare'; dark: boolean; magLat: number }
  | { kind: 'aurora_too_bright'; city: string }
  | { kind: 'event_misplaced'; need: string; date: string; base: string }
  | { kind: 'climate'; city: string; month: number; maxC: number; minC: number; wetDayShare: number; years: number[] }
  | { kind: 'days_short'; want: number; have: number; from: string; to: string }
  | { kind: 'travel_days'; out: string | null; home: string | null }

export type CheckCard = {
  type: 'check'
  assumptions: string[]
  bases: Array<{ name: string; country: string | null; dates: { start: string; end: string } | null; nights: number; why: string; covers: string[] }>
  unmet: Array<{ need: string; why: string }>
  route: Array<{ from: string; to: string; date: string; mode: 'drive' | 'flight' | 'train'; km: number; minutes: number; holiday: string | null; long?: boolean; rail?: boolean }>
  time: TimeNote[]
  flex: { need: string; base: string; nights: number } | null
  food: Array<{ city: string; dishes: string[] }>
  season: Array<{ need: string; note: string }>
}

export type PlacesCard = {
  type: 'places'
  cities: Array<{
    name: string
    climate: Array<{ month: number; maxC: number; minC: number; wetDayShare: number; years: number[] }>
    picks: Array<{ id: string; name: string; why: string; when: string; indoor: boolean; latlng: [number, number]; wikidataId: string | null; near?: string[] }>
    events: Array<{ name: string; when: string }>
  }>
}

export type Card =
  | { type: 'cities'; cities: CitySuggestion[]; dates: { start: string; end: string } | null }
  | { type: 'plan'; planId: string; title: string; days: PlanCardDay[]; warnings: string[] }
  | CheckCard
  | PlacesCard

export type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; createdAt: string; cards?: Card[]; error?: boolean; detail?: string }

/** `busy`: the server is still making a reply (also after leaving the page and coming back). */
export type Conversation = { id: string; title: string; messages: ChatMessage[]; createdAt: string; updatedAt: string; state: { planId: string | null }; busy?: boolean }

export type ConversationSummary = { id: string; title: string; createdAt: string; updatedAt: string }

export type AssistantStatus = { configured: boolean; provider: string | null; model: string | null; usageToday: { calls: number; errors: number } | null }
