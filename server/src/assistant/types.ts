import type { Category, Pace } from '../planner/types.js'
import type { PastClimate } from '../planner/climate.js'

/** One city of the trip, in visiting order. A trip may cross borders (Tokyo, then Seoul). */
export type CityStop = {
  name: string
  /** The city's own country (ISO 3166-1 alpha-2), so a city abroad is looked up in the right country. */
  countryCode: string | null
  /** Nights / days the traveller wants there, when they said so. */
  days: number | null
  /** The words the traveller wrote for it when they differ ("槟城" for George Town): still their own city. */
  said?: string
  /** State or province for a name shared by several cities ("Portland" in Maine, not Oregon). */
  region?: string | null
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
  /** The traveller asked for places to stay to be arranged too. */
  stays?: boolean
  /** Every country the traveller wants (ISO alpha-2), also when no city is named yet ("挪威、芬兰"). */
  countries?: string[]
  /** Months they mentioned without exact dates ("七八月" → [7, 8]). */
  months?: number[]
  /** What they want to do or see, in their words, with a kind the app can check (season, darkness…). */
  experiences?: Experience[]
  /** Who travels, when it shapes the picks ("适合年轻人" → "young"). */
  audience?: 'young' | 'family' | 'seniors' | 'couple' | null
  /** Whether the budget includes the international flights (null: not said). */
  budgetIncludesFlights?: boolean | null
  /** "12/20 是航班日": the day of the flight out — part of the trip, but no sightseeing. */
  flightOutDate?: string | null
  /** "1/3 是回国日": the day of the flight home — part of the trip, but no sightseeing. */
  homeDate?: string | null
  /** How many of the travellers are children ("2大1小" → 1). */
  children?: number | null
  /** What they eat: places to eat must be marked as serving it. */
  diet?: 'vegetarian' | 'vegan' | 'halal' | null
  /** "不想走太多路": gentle days, nothing far out of town. */
  lessWalking?: boolean
  /** Allergies said ("peanut", "shellfish"…, in English): dishes with them are never suggested. */
  allergies?: string[]
  /** "wheelchair" / "limited" (walks little, with a stick…): gentle days; no accessibility data is claimed. */
  mobility?: 'wheelchair' | 'limited' | null
  /** How they want to go between cities, when they said ("坐火车"). */
  transport?: 'train' | null
  /** Foods they do not eat, not for allergy ("不吃牛肉"): 'beef' | 'pork'. */
  noFoods?: string[]
  /** Kinds of place they said no to ("不要寺庙", "no temples"). */
  avoidKinds?: Array<'temple' | 'church' | 'mosque' | 'museum' | 'shopping'>
}

export const EXPERIENCE_KINDS = [
  'aurora',
  'whales',
  'skiing',
  'reindeer',
  'husky',
  'christmas',
  'fishing',
  'snow',
  'hot_spring',
  'fireworks',
  'festival',
  'beach',
  'diving',
  'hiking',
  'nightlife',
  'shopping',
  'food',
  'other',
] as const
export type ExperienceKind = (typeof EXPERIENCE_KINDS)[number]
/** A must-do of the traveller: "观鲸" → {need: "观鲸", kind: "whales"}; `top` for "优先级第一". */
export type Experience = { need: string; kind: ExperienceKind; top?: boolean }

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
  transfer?: { from: string; to: string; mode: 'drive' | 'flight' | 'train'; minutes: number; km: number; rail?: boolean } | null
  /** The whole day is the flight out / home. */
  flight?: 'out' | 'home'
  /** Hours between sunrise and sunset when shorter than 10 h, or a polar day / night. */
  daylight?: { hours: number } | 'polar_night' | 'midnight_sun' | null
  /** Must-dos placed on this day, to book locally. */
  extras?: string[]
  /** Evening kept for the aurora. */
  aurora?: boolean
  /** A public holiday that day (many places closed). */
  holiday?: boolean
}

export type Card =
  | { type: 'cities'; cities: CitySuggestion[]; dates: { start: string; end: string } | null }
  | { type: 'plan'; planId: string; title: string; days: PlanCardDay[]; warnings: string[] }
  | CheckCard
  | PlacesCard

/** One base of the trip and the traveller's wishes it covers (the AI's choice, checked against real data). */
export type CheckBase = { name: string; country: string | null; dates: { start: string; end: string } | null; nights: number; why: string; covers: string[] }

/**
 * The trip check shown above a plan: which wish is done where, what cannot be done and why, how the bases
 * connect, and the time checks the app computed (dates, holidays, daylight, aurora darkness, flight time).
 */
export type CheckCard = {
  type: 'check'
  assumptions: string[]
  bases: CheckBase[]
  unmet: Array<{ need: string; why: string }>
  route: Array<{ from: string; to: string; date: string; mode: 'drive' | 'flight' | 'train'; km: number; minutes: number; holiday: string | null; long?: boolean; rail?: boolean }>
  time: TimeNote[]
  flex: { need: string; base: string; nights: number } | null
  /** Typical cheap local dishes (AI general knowledge, to look for locally). */
  food: Array<{ city: string; dishes: string[] }>
  /** Season notes from general knowledge (whale season, fireworks dates…): approximate, to verify. */
  season: Array<{ need: string; note: string }>
}

/** A time check the app computed from data (not the AI): kind + the numbers / names behind it. */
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
  /** The days left for sightseeing (without the flight days) are fewer than the traveller asked for. */
  | { kind: 'days_short'; want: number; have: number; from: string; to: string }
  /** The flight out and the flight home are days of their own, without sightseeing. */
  | { kind: 'travel_days'; out: string | null; home: string | null }

/** Real places (Wikidata) the AI picked for each city, with why and when; no plan yet. */
export type PlacesCard = {
  type: 'places'
  cities: Array<{
    name: string
    climate: Array<{ month: number; maxC: number; minC: number; wetDayShare: number; years: number[] }>
    picks: Array<{ id: string; name: string; why: string; when: string; indoor: boolean; latlng: [number, number]; wikidataId: string | null; near?: string[] }>
    /** Seasonal events from general knowledge (name + rough dates), to verify. */
    events: Array<{ name: string; when: string }>
  }>
}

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

/**
 * `asked`: the follow-up questions already asked (each at most once; an unanswered one becomes an assumption).
 * `shown`: real places already recommended (a follow-up goes one level deeper instead of repeating them).
 * `askedLogistics`: older conversations (before `asked`).
 */
/** One of the places a name can be, as offered in "which one do you mean?". */
export type PlaceOption = { label: string; name: string; nameEn: string | null; countryCode: string | null; placeType: string }

export type ConversationState = {
  brief: Brief
  planId: string | null
  suggestions: CitySuggestion[]
  askedLogistics?: boolean
  asked?: FollowUp[]
  shown?: string[]
  /** A start date the app assumed (not said by the traveller). */
  assumedStart?: string | null
  /** The app asked which of several places of one name was meant (Georgia the country or the US state). */
  pendingPlace?: { said: string; options: PlaceOption[] } | null
  /** Days of sightseeing the traveller asked for, kept when flight days are added ("各 7 天" = 14). */
  wantDays?: number | null
}

export type FollowUp = 'year' | 'dates' | 'place' | 'flights_in_budget' | 'flights' | 'pace'

export type Conversation = {
  id: string
  title: string
  state: ConversationState
  messages: ChatMessage[]
  createdAt: string
  updatedAt: string
}

/** What the model returns when it reads a new user message. */
/** One change to an existing plan. */
export type PlanChange = {
  op: 'remove_place' | 'add_places' | 'regenerate_day' | 'replan' | ''
  /** 1-based day, when the change is for one day. */
  day?: number | null
  /** The place to remove, as they named it. */
  place?: string | null
  /** How many places to add. */
  count?: number | null
  /** What to add or favour, in English words matched against place names and types ("temple", "museum"). */
  keywords?: string[]
  interests?: Category[]
  avoid?: Category[]
  popularity?: Brief['popularity'] | ''
}

export type Understanding = {
  brief: Partial<Brief>
  action: 'ask' | 'suggest_cities' | 'recommend' | 'plan' | 'modify' | 'answer'
  /** Cities that fit the wishes when none is named, with their country ({name, country}) or as plain names. */
  consider_cities?: Array<string | Partial<CityStop> | { name?: string; country?: string }>
  /** For "recommend" when the user asks to go deeper ("具体一点"). */
  deeper?: boolean
  chosen_cities?: Array<string | Partial<CityStop>>
  /** Every place name in the latest message as written (cities, states, islands; not countries). */
  places_said?: string[]
  /** Every change asked for in one message ("去掉 X、第 2 天加 2 个寺庙"), in order. */
  changes?: PlanChange[]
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
