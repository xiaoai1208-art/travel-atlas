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
  /** Diets the place is marked as serving in OpenStreetMap (diet:vegetarian=yes / only …). */
  diet?: string[]
  brand?: string | null
  phone?: string | null
  /** Its country (ISO), when Wikidata says. */
  countryCode?: string
  /** Height above sea level (m), for peaks. */
  elevationM?: number
  /** The name the traveller said that found it ("长城"), when it came from that search. */
  wish?: string
}

export type DayWeather = {
  weatherCode: number
  maxC: number
  minC: number
  precipitationProbability: number | null
}

export type Diet = 'vegetarian' | 'vegan' | 'halal'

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
  /** Must-dos and sights the traveller named in their own words ("看红毛猩猩", "黑风洞"): a real place that does each is put in the plan. */
  wishes?: string[]
  /** The places chosen for those must-dos: kept even when they are a long way out (the Terracotta Army). */
  pinIds?: string[]
  /** The traveller asked to go between cities by train (or a town on the way has no cars, Zermatt). */
  transport?: 'train'
  /** Multi-city trips: consecutive date ranges, one destination each. */
  segments?: Array<{ destination: PlanInput['destination']; startDate: string; endDate: string; transit?: boolean }>
  /** Set by the service for one city's sub-plan: the transfer that opens its first day. */
  transferIn?: Transfer | null
  /**
   * Arrival and departure. `arriveAt` / `leaveAt` are local times ("HH:MM") of landing on the first day and
   * of the flight / train home on the last day, when the traveller knows them. Without them the first and
   * last days are half days (`edgeDays: 'half'`, the default) unless the traveller says they are full days
   * (they arrive the day before, or leave late at night).
   */
  arriveAt?: string | null
  leaveAt?: string | null
  edgeDays?: 'half' | 'full'
  /** What the travellers eat: places to eat are only those marked as serving it. */
  diet?: Diet | null
  /** "不想走太多路": nothing far out of town, gentle days. */
  lessWalking?: boolean
  /** Needs carried to the trip (shown first in the handbook): allergies (English words), mobility, children. */
  allergies?: string[]
  /** Foods they do not eat (not allergies): 'beef' | 'pork'. */
  noFoods?: string[]
  mobility?: 'wheelchair' | 'limited' | null
  children?: number
  /** The first / last day of the trip is only the flight out / home ("12/20 是航班日"): no sightseeing. */
  flightDayFirst?: boolean
  flightDayLast?: boolean
  /** Where the traveller comes from ("Kuala Lumpur"), for the arrival / departure notes. */
  origin?: string | null
  /** Places the traveller does not want (Wikidata IDs or names, e.g. "Yasukuni Shrine"). */
  avoidPlaces?: string[]
  /** Kinds of place they said no to ("不要寺庙"): none of them is planned. */
  avoidKinds?: Array<'temple' | 'church' | 'mosque' | 'museum' | 'shopping'>
  /** Set by the service for one city's sub-plan: whether its first day starts / last day ends the whole trip. */
  tripStart?: boolean
  tripEnd?: boolean
  /** Set by the service: the city has a dense public-transport network worth suggesting over taxis. */
  transit?: boolean
  /** Who asked for the plan: the AI assistant (it read the request, chose cities and days) or the planner form. */
  via?: 'assistant' | 'form'
  /** The traveller asked for places to stay to be arranged ("住宿也帮我安排"). */
  stays?: boolean
  /** Set by the service: public holidays in this city's country on the trip dates (date → name). */
  holidays?: Record<string, string>
  /**
   * Must-do experiences the assistant matched to a city (index into segments, 0 for a one-city trip):
   * each gets a day there as a slot to book locally — no operator, time or price is made up.
   */
  extras?: Array<{ segment: number; need: string; kind: string }>
  /** Cities (segment indices) where the aurora is wished for and the nights are dark: evenings kept for it. */
  auroraSegments?: number[]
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
  travelMode?: 'walk' | 'drive' | 'transit'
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
/** A break; `free` = an open afternoon (wander, shop, back to the hotel) left on purpose every few days. */
export type RestItem = { kind: 'rest'; start: string; end: string; free?: boolean }
/** Getting from the previous city to this one, at the start of the first day there. */
export type Transfer = {
  fromName: string
  toName: string
  minutes: number
  km: number
  /** 'flight' when the cities are too far apart to drive (or no road exists): no time is guessed. */
  mode: 'drive' | 'flight' | 'train'
  /** 'routed' = Geoapify road route; 'estimated' = from straight-line distance. */
  source: 'routed' | 'estimated'
  /** Too far to drive in a day (over ~400 km by road): flight, night train or long-distance bus. `minutes` = the drive. */
  long?: boolean
  /** In a cold or dark season: winter roads, short days. */
  winter?: boolean
  /**
   * Whether both towns have a railway station (Wikidata, within a few km): true → a train may be an
   * option; false → no train between them (Tromsø has no railway); absent → not checked.
   */
  rail?: boolean
}
/**
 * A journey on the plan. `edge`: 'arrive' = landing at the start of the trip, 'leave' = going home at the end
 * (times are the traveller's when known, otherwise a placeholder to adjust); without `edge`, between two cities.
 */
export type TransferItem = Transfer & {
  kind: 'transfer'
  start: string
  end: string
  edge?: 'arrive' | 'leave'
  timeKnown?: boolean
  /** The whole day is the flight out / home (the traveller said so): nothing else is planned that day. */
  flightDay?: boolean
}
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
  | 'heat'
  | 'closed_then'
  | 'too_far'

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
  /** Landing at the start of the trip / going home at the end (first / last day of the whole trip). */
  arrival?: TransferItem | null
  departure?: TransferItem | null
  /** When sightseeing can start and must end ("HH:MM"), on days shortened by travel or a free afternoon. */
  bounds?: { start: string; end: string } | null
  /** An open afternoon left on purpose. */
  free?: boolean
  /** A hot day (forecast high ≥ 31 °C, or a usual high ≥ 30 °C for the dates): midday indoors. */
  hot?: boolean
  /** A cold season here (usual or forecast highs below 5 °C): no outdoor summer places. */
  cold?: boolean
  /** A public holiday ("Christmas Day"): many places close or open shorter. */
  holiday?: string
  /**
   * First day in a city: what these dates were usually like there in recent years (observations,
   * Open-Meteo / ERA5), for packing. Not a forecast.
   */
  climate?: { minC: number; maxC: number; wetDayShare: number; years: number[] }
  /** Must-do experiences placed on this day (see PlanInput.extras): to book locally. */
  extras?: Array<{ need: string; kind: string }>
  /** The evening is kept for the aurora (decide on the day from the forecast). */
  aurora?: boolean
}

export type PlanWarning = 'forecast_partial' | 'forecast_none' | 'forecast_failed' | 'few_candidates' | 'no_candidates'

/**
 * A place to stay near a city's centre, when the traveller asked for stays to be arranged: a real
 * listing from OpenStreetMap (Geoapify), not booked, price not known.
 */
export type StaySuggestion = {
  /** First day spent in the city (0-based), and nights there. */
  dayIndex: number
  nights: number
  name: string
  latlng: [number, number]
  address: string | null
  phone: string | null
  website: string | null
  stars: number | null
  osmUrl: string | null
  /** Other listings nearby, to compare. */
  alternatives: Array<{ name: string; address: string | null; website: string | null }>
}

export type Plan = {
  engine: { id: string; version: number }
  days: PlanDay[]
  warnings: PlanWarning[]
  /** Minutes reserved between stops for moving around — a planning margin, not a travel-time estimate. */
  bufferMin: number
  /** Places to stay per city, only when asked for. */
  stays?: StaySuggestion[]
}

/**
 * `climateMaxC`: average daily high on these dates in recent years (observations), used for days the
 * forecast does not reach yet — e.g. to keep midday indoors in a hot July.
 */
export type Weather = {
  byDate: Record<string, DayWeather>
  forecastUntil: string | null
  utcOffsetSec?: number | null
  climateMaxC?: number | null
  /** The forecast could not be fetched (not the same as dates beyond its 16 days). */
  failed?: boolean
}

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
