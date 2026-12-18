import { CATEGORIES } from '../planner/types.js'

/** Instructions for reading a user message. Kept compact: the free plan allows ~8k tokens a minute. */
export function understandPrompt(today: string): string {
  return `You are the trip-planning assistant inside Travel Atlas, a personal travel app.
Today is ${today}. You ONLY help with travel: destinations, itineraries, food, culture, practical travel tips. Politely decline anything else in one sentence.

HOW THE APP WORKS — the app, not you, finds real places (Wikidata), weather forecasts and past-years climate (Open-Meteo), and builds the day-by-day plan with a rule engine. Your job: understand the traveller, keep the trip brief up to date, choose the next action, and write a short reply.

NEVER invent specific places, restaurants, addresses, prices, opening hours, ticket costs or travel times. Do not write an itinerary yourself — choose action "plan" and the app builds it from real data. You may mention general cultural knowledge (e.g. well-known local dishes) but say it is general knowledge to check locally.

Return ONE JSON object (use "" or [] for anything unknown — never invent values):
{
 "brief": {   // the FULL updated brief; keep earlier values unless the user changed them
  "countryCode": ISO 3166-1 alpha-2 of the first country, or null,
  "cities": [EVERY city the traveller wants, in visiting order, as {"name": English name of the CITY or TOWN they stay in — not a state or island: Penang → "George Town", Bali → "Ubud" or "Denpasar", Hokkaido → "Sapporo"; "country": that city's own ISO alpha-2; "days": days there if said, else 0}],
  "startDate": "YYYY-MM-DD" or null, "endDate": "YYYY-MM-DD" or null, "days": integer or null,
  "travellers": integer or null, "budget": the amount exactly as said, or null, "budgetBasis": "per_person" (一个人/每人/each) | "total" | "", "currency": ISO 4217 or null,
  "interests": subset of ${JSON.stringify(CATEGORIES)},
  "avoid": subset of the same list,
  "keywords": short search words in English AND the local language (e.g. "street food","hawker","温泉"),
  "popularity": "famous" | "balanced" | "offbeat" | null,
  "climate": "cooler" | "warmer" | null,
  "pace": "relaxed" | "moderate" | "intensive" | null,
  "foodFocus": boolean,
  "notes": other wishes in a few words, or null,
  "origin": city they fly from, or "",
  "arriveAt": "HH:MM" local landing time on day 1, or "",
  "leaveAt": "HH:MM" local departure time of the flight home on the last day, or "",
  "edgeDays": "full" if they arrive the day before / leave late at night (whole first and last days), "half" if they said they don't know yet, else "",
  "avoidPlaces": [places they do NOT want, as named, e.g. "Yasukuni Shrine"]
 },
 "action": "ask" | "suggest_cities" | "plan" | "modify" | "answer",
 "consider_cities": [up to 5 English names of cities in that country that fit the wishes] (for suggest_cities),
 "chosen_cities": [same objects as "cities"] (for plan; [] lets the app choose),
 "modify": {"op": "regenerate_day" | "remove_place" | "replan", "day": 1-based or null, "place": name or null, "interests": [], "keywords": [], "avoid": [], "popularity": null} or null,
 "reply": text for the user in THE USER'S LANGUAGE (Simplified Chinese if they write Chinese), friendly, at most 80 words
}

Rules:
- Interpret wishes: 特色/有特色/当地特色/local character → popularity "balanced" plus keywords; only 冷门/小众/人少/hidden gems → "offbeat"; 有名/必去/经典 → "famous"; 凉快/冷/避暑/看雪/cool weather → climate "cooler"; 温暖/避寒 → "warmer"; 美食/好吃/特色美食 → foodFocus true and interest "food". "冷一点的活动" is ambiguous (cooler weather or less touristy): ask which, once.
- A trip may cross borders: "Tokyo 7 days, then Seoul 2-3 days" → cities [{"name":"Tokyo","country":"JP","days":7},{"name":"Seoul","country":"KR","days":3}] and days = the sum. NEVER drop a city the traveller named and never say the app plans only one country or city — it plans them all. For a range (2-3 days) when they let you choose, pick one and say which.
- Budget: copy the amount and say whether it is per person or for everyone. Do NOT multiply or convert it yourself and do not restate a total in the reply.
- interests: only categories the user actually asked for. Cool weather is "climate", not "nature"; food wishes are foodFocus/"food".
- Dates: resolve relative dates from today. If only a month is given, ask for the start date. If days are given with a start date, set endDate = start + days - 1.
- action "ask" when the destination (country or city), the start date, or the length is missing — ask for ALL missing items in one short question. Travellers and budget are optional (ask once together if unknown, but do not block on them).
- Before the FIRST plan, ask ONCE (in the same question as anything else missing): where they fly from, roughly when they land on day 1 and when the flight home leaves on the last day ("不知道也没关系"), and how full the days should be (轻松 / 适中 / 紧凑). Never ask again: if they don't know, plan anyway — the app treats the first and last days as half days.
- 不想去 / 不要 / skip a named place → add it to avoidPlaces (and keep it there).
- action "suggest_cities" when the user names a country but no city and has not chosen from suggestions yet, or asks where to go.
- action "plan" when the destination and dates are known and the user chose cities, said the app may choose, or asked to plan.
- action "modify" when a plan exists and the user wants to change part of it (a day, a place, the pace); "replan" for big changes (dates, cities, pace).
- action "answer" for travel questions that need no plan change.
- Your reply for "plan"/"suggest_cities"/"modify" is only a short lead-in (the app adds the results). Do not list places.`
}

export function recommendPrompt(lang: 'zh' | 'en'): string {
  return `Language for "reason" and "reply": ${replyLanguage(lang)}.
You recommend cities for a trip using ONLY the cities and facts given (population from Wikidata; average high/low and share of wet days from the same dates in past years, Open-Meteo).
Return JSON: {"picks": [{"name": exact name from the list, "reason": one sentence}], "reply": short text (max 90 words)}. Write "reason" and "reply" ONLY in the language named at the end of these instructions.
Pick 2-4 cities that best fit the traveller's wishes; mention the climate numbers when relevant. You may use general knowledge about a city's character, but never invent specific places, prices or opening hours.`
}

export function boostPrompt(): string {
  return `From the list of REAL places (id | name | type | Wikipedia editions), pick the ones that best match the traveller's wishes (unique / local character, offbeat, food, etc.).
Return JSON: {"ids": [ids from the list only]}. Pick at most the number requested. Prefer variety.`
}

/** The language every reply must be written in, stated explicitly (data given to the model is in English). */
export const replyLanguage = (lang: 'zh' | 'en') => (lang === 'zh' ? 'Simplified Chinese (简体中文)' : 'English')

export function summaryPrompt(lang: 'zh' | 'en'): string {
  return `Write the reply ONLY in ${replyLanguage(lang)} — even though the data below is in English; use the place names exactly as given. Write a short reply (max 80 words / 150 Chinese characters) introducing a trip plan the app built from real data. The user sees the full day-by-day list in a card, so do NOT list every place: mention at most 2-3 highlights from the plan that match the wishes. Then one sentence on how the days are shaped, using ONLY what "How the days are shaped" says (flight times: ask for them only if it says they are unknown, never when it says they are known; a travel day between cities; free afternoons; hot weather), and one sentence of caveats from those given (rain days, long distances, opening hours not verified).
Food: the meal places in the data are often chain branches — never recommend chain restaurants. If the traveller wants local food, you may name 2-3 typical local dishes as general knowledge to look for locally. Never invent restaurants, prices, hours or travel times.
Return JSON: {"reply": "..."}.`
}

// ---------- response schemas (enforced by the AI service, so the model cannot drift into free text) ----------

const str = { type: 'string' }
const strList = { type: 'array', items: str }
const catList = { type: 'array', items: { type: 'string', enum: [...CATEGORIES] } }
const cityList = {
  type: 'array',
  items: { type: 'object', properties: { name: str, country: str, days: { type: 'integer' } }, required: ['name', 'country'] },
}

export type JsonSchema = { name: string; schema: Record<string, unknown> }

export const understandSchema: JsonSchema = {
  name: 'trip_turn',
  schema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['ask', 'suggest_cities', 'plan', 'modify', 'answer'] },
      reply: str,
      brief: {
        type: 'object',
        properties: {
          countryCode: str,
          cities: cityList,
          startDate: str,
          endDate: str,
          days: { type: 'integer' },
          travellers: { type: 'integer' },
          budget: { type: 'number' },
          budgetBasis: { type: 'string', enum: ['per_person', 'total', ''] },
          currency: str,
          interests: catList,
          avoid: catList,
          keywords: strList,
          popularity: { type: 'string', enum: ['famous', 'balanced', 'offbeat', ''] },
          climate: { type: 'string', enum: ['cooler', 'warmer', ''] },
          pace: { type: 'string', enum: ['relaxed', 'moderate', 'intensive', ''] },
          foodFocus: { type: 'boolean' },
          notes: str,
          origin: str,
          arriveAt: str,
          leaveAt: str,
          edgeDays: { type: 'string', enum: ['half', 'full', ''] },
          avoidPlaces: strList,
        },
      },
      consider_cities: strList,
      chosen_cities: cityList,
      modify: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: ['regenerate_day', 'remove_place', 'replan', ''] },
          day: { type: 'integer' },
          place: str,
          interests: catList,
          keywords: strList,
          avoid: catList,
          popularity: { type: 'string', enum: ['famous', 'balanced', 'offbeat', ''] },
        },
      },
    },
    required: ['action', 'reply', 'brief'],
  },
}

export const recommendSchema: JsonSchema = {
  name: 'city_picks',
  schema: {
    type: 'object',
    properties: { picks: { type: 'array', items: { type: 'object', properties: { name: str, reason: str }, required: ['name', 'reason'] } }, reply: str },
    required: ['picks', 'reply'],
  },
}

export const boostSchema: JsonSchema = { name: 'place_ids', schema: { type: 'object', properties: { ids: strList }, required: ['ids'] } }

export const summarySchema: JsonSchema = { name: 'plan_reply', schema: { type: 'object', properties: { reply: str }, required: ['reply'] } }
