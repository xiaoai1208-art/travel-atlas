import type { MessageKey } from '../../i18n/zh'
import type { Continent } from './types'

export const continents: Continent[] = ['asia', 'europe', 'africa', 'north_america', 'south_america', 'oceania', 'antarctica']

export const continentLabel: Record<Continent, MessageKey> = {
  asia: 'continent.asia',
  europe: 'continent.europe',
  africa: 'continent.africa',
  north_america: 'continent.north_america',
  south_america: 'continent.south_america',
  oceania: 'continent.oceania',
  antarctica: 'continent.antarctica',
}

/** WMO weather interpretation codes used by Open-Meteo. */
export function weatherKey(code: number): MessageKey {
  if (code === 0) return 'weather.clear'
  if (code === 1) return 'weather.mainlyClear'
  if (code === 2) return 'weather.partlyCloudy'
  if (code === 3) return 'weather.overcast'
  if (code === 45 || code === 48) return 'weather.fog'
  if (code >= 51 && code <= 57) return 'weather.drizzle'
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'weather.rain'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'weather.snow'
  if (code >= 95) return 'weather.thunder'
  return 'weather.unknown'
}
