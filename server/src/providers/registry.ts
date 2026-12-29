import type { Env } from '../env.js'

export type ProviderId =
  | 'opentripmap'
  | 'geoapify'
  | 'geoapify_tiles'
  | 'openrouteservice'
  | 'openmeteo'
  | 'frankfurter'
  | 'wikipedia'
  | 'wikimedia_commons'
  | 'wikidata'
  | 'nominatim'
  | 'transitous'
  | 'nager'
  | 'state_dept'
  | 'groq'
  | 'gemini'
  | 'ollama'

export type ProviderConfig = {
  id: ProviderId
  name: string
  homepage: string
  attribution: string
  /** Name of the env var holding the key, if one is required. */
  keyEnv?: keyof Env
  /** Requests per second we allow ourselves (kept below the provider's limit). */
  ratePerSecond: number
  /** Soft daily cap, kept below the provider's free-plan quota as a safety margin. */
  dailyLimit: number
  /** Time zone whose midnight resets the daily quota, if not UTC. */
  resetTimeZone?: string
  /** Official free-plan quota, shown in the status page. */
  officialQuota: string
  defaultTtlSeconds: number
  /** Per-request timeout; SPARQL queries can be slow. */
  timeoutMs?: number
}

const DAY = 86_400

/**
 * Free-plan limits verified on 2026-11-30. If a provider changes its plan,
 * update the numbers here — nothing else needs to change.
 */
export const providers: Record<ProviderId, ProviderConfig> = {
  opentripmap: {
    id: 'opentripmap',
    name: 'OpenTripMap',
    homepage: 'https://opentripmap.io/',
    attribution: 'OpenTripMap (ODbL), data © OpenStreetMap contributors, Wikidata',
    keyEnv: 'OPENTRIPMAP_API_KEY',
    ratePerSecond: 5,
    dailyLimit: 4_500,
    officialQuota: '5,000 / day, 10 / s, non-commercial',
    defaultTtlSeconds: 30 * DAY,
  },
  geoapify: {
    id: 'geoapify',
    name: 'Geoapify',
    homepage: 'https://www.geoapify.com/',
    attribution: 'Powered by Geoapify, data © OpenStreetMap contributors',
    keyEnv: 'GEOAPIFY_API_KEY',
    ratePerSecond: 4,
    dailyLimit: 2_700,
    officialQuota: '3,000 credits / day, 5 / s',
    defaultTtlSeconds: 14 * DAY,
  },
  geoapify_tiles: {
    id: 'geoapify_tiles',
    name: 'Geoapify map tiles',
    homepage: 'https://www.geoapify.com/map-tiles/',
    attribution: 'Powered by Geoapify · © OpenMapTiles · © OpenStreetMap contributors',
    keyEnv: 'GEOAPIFY_API_KEY',
    // Tiles share the Geoapify account; they are cached on disk, so each tile is fetched once.
    ratePerSecond: 5,
    dailyLimit: 2_000,
    officialQuota: 'shares the 3,000 credits / day of the Geoapify key',
    defaultTtlSeconds: 30 * DAY,
  },
  openrouteservice: {
    id: 'openrouteservice',
    name: 'openrouteservice',
    homepage: 'https://openrouteservice.org/',
    attribution: '© openrouteservice.org by HeiGIT, data © OpenStreetMap contributors',
    keyEnv: 'ORS_API_KEY',
    ratePerSecond: 0.6,
    dailyLimit: 1_800,
    officialQuota: '2,000 directions / day, 40 / min',
    defaultTtlSeconds: 30 * DAY,
  },
  openmeteo: {
    id: 'openmeteo',
    name: 'Open-Meteo',
    homepage: 'https://open-meteo.com/',
    attribution: 'Weather data by Open-Meteo.com (CC BY 4.0)',
    ratePerSecond: 5,
    dailyLimit: 9_000,
    officialQuota: '10,000 / day, 5,000 / h, 600 / min, non-commercial',
    defaultTtlSeconds: 3 * 3600,
  },
  frankfurter: {
    id: 'frankfurter',
    name: 'Frankfurter',
    homepage: 'https://frankfurter.dev/',
    attribution: 'Exchange rates via Frankfurter (central bank reference rates)',
    ratePerSecond: 2,
    dailyLimit: 2_000,
    officialQuota: 'No published limit, no key',
    defaultTtlSeconds: 6 * 3600,
  },
  wikipedia: {
    id: 'wikipedia',
    name: 'Wikipedia',
    homepage: 'https://www.wikipedia.org/',
    attribution: 'Text from Wikipedia (CC BY-SA 4.0)',
    ratePerSecond: 1,
    dailyLimit: 5_000,
    officialQuota: '~500 / h without identification; higher with User-Agent',
    defaultTtlSeconds: 14 * DAY,
  },
  wikimedia_commons: {
    id: 'wikimedia_commons',
    name: 'Wikimedia Commons',
    homepage: 'https://commons.wikimedia.org/',
    attribution: 'Images from Wikimedia Commons (licence per file)',
    ratePerSecond: 1,
    dailyLimit: 5_000,
    officialQuota: '~500 / h without identification; higher with User-Agent',
    defaultTtlSeconds: 30 * DAY,
  },
  wikidata: {
    id: 'wikidata',
    name: 'Wikidata',
    homepage: 'https://www.wikidata.org/',
    attribution: 'Data from Wikidata (CC0)',
    ratePerSecond: 0.7,
    dailyLimit: 6_000,
    officialQuota: 'Query service: 60 s processing time / min per client; User-Agent required',
    defaultTtlSeconds: 30 * DAY,
    timeoutMs: 65_000,
  },
  nominatim: {
    id: 'nominatim',
    name: 'Nominatim (OpenStreetMap)',
    homepage: 'https://nominatim.openstreetmap.org/',
    attribution: 'Search data © OpenStreetMap contributors (ODbL)',
    ratePerSecond: 1,
    dailyLimit: 2_000,
    officialQuota: 'Max 1 request / s, User-Agent required, no bulk use',
    defaultTtlSeconds: 30 * DAY,
  },
  nager: {
    id: 'nager',
    name: 'Nager.Date',
    homepage: 'https://date.nager.at/',
    attribution: 'Public holidays via Nager.Date (open source, MIT)',
    ratePerSecond: 1,
    dailyLimit: 500,
    officialQuota: 'No published limit, no key',
    defaultTtlSeconds: 30 * DAY,
  },
  state_dept: {
    id: 'state_dept',
    name: 'U.S. Department of State travel advisories',
    homepage: 'https://travel.state.gov/',
    attribution: 'Travel advisory levels from the U.S. Department of State (travel.state.gov)',
    ratePerSecond: 1,
    dailyLimit: 200,
    officialQuota: 'Public data API, no key',
    defaultTtlSeconds: DAY,
  },
  transitous: {
    id: 'transitous',
    name: 'Transitous (public transport)',
    homepage: 'https://transitous.org/',
    attribution: 'Public transport routing by Transitous (transitous.org/sources), map data © OpenStreetMap contributors',
    ratePerSecond: 1,
    // Their guidance: above ~720 routing requests a day, talk to the maintainers first.
    dailyLimit: 500,
    officialQuota: 'No hard limit; > 720 routing requests / day needs coordination. Non-commercial, open-source apps only.',
    defaultTtlSeconds: DAY,
  },
  groq: {
    id: 'groq',
    name: 'Groq (AI assistant)',
    homepage: 'https://console.groq.com/',
    attribution: 'Conversation by an open model running on GroqCloud',
    keyEnv: 'GROQ_API_KEY',
    ratePerSecond: 0.4,
    dailyLimit: 900,
    officialQuota: 'Free plan: 30 requests / min, 1,000 / day, 8,000 tokens / min (gpt-oss-120b, checked 2026-12-01)',
    defaultTtlSeconds: 0,
    timeoutMs: 60_000,
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini (AI assistant)',
    homepage: 'https://aistudio.google.com/',
    attribution: 'Conversation by Google Gemini',
    keyEnv: 'GEMINI_API_KEY',
    ratePerSecond: 0.15,
    dailyLimit: 450,
    resetTimeZone: 'America/Los_Angeles',
    officialQuota: 'Free tier: per-model limits shown in AI Studio; free-tier prompts may be used by Google to improve its products (checked 2026-12-01)',
    defaultTtlSeconds: 0,
    timeoutMs: 90_000,
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (local AI assistant)',
    homepage: 'https://ollama.com/',
    attribution: 'Conversation by a model running on this computer',
    ratePerSecond: 2,
    dailyLimit: 100_000,
    officialQuota: 'Runs locally — no quota',
    defaultTtlSeconds: 0,
    timeoutMs: 240_000,
  },
}

export function providerKey(env: Env, id: ProviderId): string | undefined {
  const keyEnv = providers[id].keyEnv
  return keyEnv ? (env[keyEnv] as string | undefined) : undefined
}

export function userAgent(env: Env): string {
  const contact = env.WIKIMEDIA_CONTACT ?? 'not-configured'
  return `TravelAtlas/0.1 (personal travel planner; ${contact})`
}
