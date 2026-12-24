import { useQueries, useQuery } from '@tanstack/react-query'
import { useI18n } from '../../i18n/I18nProvider'
import { api } from '../../lib/api'
import { joinTripName, localizeNotes, localizeTitle, splitTripName } from './localize'
import type { Activity, TripDay, TripDetail } from './types'
import { countryParam } from './countries'

const CJK = /[㐀-鿿]/
const DAY = 24 * 3_600_000
const isQid = (s: string | null | undefined): s is string => !!s && /^Q\d+$/.test(s)

/** City names in the reader's language ("雷克雅未克" ↔ "Reykjavík"); null until known or when there is none. */
function usePartNames(parts: string[], country: string | null): Map<string, string | null> {
  const { lang } = useI18n()
  const todo = [...new Set(parts)].filter((p) => p && (lang === 'en' ? CJK.test(p) : !CJK.test(p)))
  const qs = useQueries({
    queries: todo.map((p) => ({
      queryKey: ['place-name', lang, country, p],
      queryFn: () => api<{ name: string | null }>(`/geo/place-name?q=${encodeURIComponent(p)}&lang=${lang}${country ? `&country=${country}` : ''}`),
      staleTime: DAY,
      retry: false,
    })),
  })
  const out = new Map<string, string | null>()
  todo.forEach((p, i) => out.set(p, qs[i]?.data?.name ?? null))
  return out
}

/** A generated trip name / destination ("A · B 行程") with each city in the reader's language; unchanged if any city is unknown. */
export function useLocalizedTripText(name: string, destination: string, country: string | null = null) {
  const { lang } = useI18n()
  const n = splitTripName(name)
  const d = splitTripName(destination)
  // Only multi-part names, the planner's "… 行程 / trip" names and destinations are place lists worth translating.
  const nameIsPlaces = n.parts.length > 1 || n.suffix !== null
  const names = usePartNames([...(nameIsPlaces ? n.parts : []), ...d.parts], country)
  const tr = (parts: string[]) => {
    const out = parts.map((p) => (names.has(p) ? names.get(p) : p))
    return out.every((x): x is string => !!x) ? out : null
  }
  const nameParts = nameIsPlaces ? tr(n.parts) : null
  const destParts = tr(d.parts)
  return {
    name: nameParts ? joinTripName(nameParts, n.suffix, lang) : name,
    destination: destParts ? destParts.join(' · ') : destination,
  }
}

/** App-written lines that name a city: the journey to the next city and "no sights near X". */
const CITY_LINES = [
  /^(?:航班落地，前往|Land and head into )(.+?)(?:（暂定|\s\(provisional|$)/,
  /^(?:离开(.+?)，前往机场|Leave (.+?) for the airport)/,
  /^(?:前往|To )(.+)$/,
  /^从(.+?)开车约 /,
  /^About .+? by car from (.+?), about /,
  /^与(.+?)相距约 /,
  /^About \d+ km from (.+?) — /,
  /^(.+?)附近没有找到可靠的景点数据/,
  /^No reliable sights were found around (.+?) \(/,
]
const cityOf = (m: RegExpExecArray | null) => m?.[1] ?? m?.[2]
function citiesIn(text: string): string[] {
  return text.split('\n').flatMap((l) => CITY_LINES.map((r) => cityOf(r.exec(l.trim()))).filter((x): x is string => !!x))
}

/** Activities the app wrote (titles, notes, Wikidata place names) in the reader's language. */
export function useActivityLocalizer(days: TripDay[] | undefined, country: string | null = null) {
  const { lang } = useI18n()
  const cityNames = usePartNames(
    (days ?? []).flatMap((d) => [...citiesIn(d.notes), ...d.activities.flatMap((a) => [...citiesIn(a.title), ...citiesIn(a.info ?? ''), ...citiesIn(a.notes)])]),
    country,
  )
  /** Swap city names, but only inside the app's own lines (never in text the user typed). */
  const cities = (text: string) =>
    text
      .split('\n')
      .map((l) => {
        const city = CITY_LINES.map((r) => cityOf(r.exec(l.trim()))).find((x): x is string => !!x)
        const to = city ? cityNames.get(city) : null
        return city && to ? l.split(city).join(to) : l
      })
      .join('\n')
  const qids = [...new Set((days ?? []).flatMap((d) => d.activities.filter((a) => a.sourceProvider === 'wikidata').map((a) => a.externalId)).filter(isQid))].sort()
  const names = useQuery({
    queryKey: ['item-names', lang, qids.join(',')],
    queryFn: () => api<{ names: Record<string, string | null> }>(`/geo/names?ids=${qids.join(',')}&lang=${lang}`).then((r) => r.names),
    enabled: qids.length > 0,
    staleTime: DAY,
    retry: false,
  })
  /** The translated place name, only for names the app filled in (the user did not change them). */
  const placeFor = (a: Activity): string | null => {
    if (a.sourceProvider !== 'wikidata' || !isQid(a.externalId) || !a.placeName) return null
    if (!a.title.includes(a.placeName)) return null
    return names.data?.[a.externalId] ?? null
  }
  // The planner's own copy in the reader's language, when it kept one (only until the traveller edits).
  const altOf = (a: Activity) => (a.alt && a.alt.lang === lang ? a.alt : null)
  return {
    // The saved other-language copy still names cities as the plan had them ("Land and head into 京都市"):
    // those are swapped like in any app line.
    title: (a: Activity) => cities(altOf(a)?.title || localizeTitle(a.title, lang, placeFor(a))),
    placeName: (a: Activity) => altOf(a)?.placeName || placeFor(a) || a.placeName,
    /** The app's info line of an activity in the reader's language. */
    info: (a: Activity) => cities(altOf(a)?.info ?? (a.info ? localizeNotes(a.info, lang) : a.info)),
    /** A day's app notes in the reader's language. */
    dayNotes: (d: TripDay) => cities(d.notesAlt && d.notesAlt.lang === lang ? (d.notesAlt.notes ?? '') : d.notes ? localizeNotes(d.notes, lang) : d.notes),
    notes: (text: string) => cities(localizeNotes(text, lang)),
  }
}

/** A read-only copy of the trip with the app's own text in the reader's language (for the handbook). */
export function useLocalizedTrip(trip: TripDetail | undefined): TripDetail | undefined {
  const { lang } = useI18n()
  const text = useLocalizedTripText(trip?.name ?? '', trip?.destinationName ?? '', countryParam(trip))
  const loc = useActivityLocalizer(trip?.days, countryParam(trip))
  if (!trip) return trip
  // The planner kept its own text in the other language too: use it whole when it is the reader's.
  const mine = (alt: TripDetail['notesAlt']) => (alt && alt.lang === lang ? alt : null)
  return {
    ...trip,
    name: text.name,
    destinationName: text.destination,
    notes: mine(trip.notesAlt)?.notes ?? (trip.notes ? localizeNotes(trip.notes, lang) : trip.notes),
    days: trip.days.map((d) => ({
      ...d,
      notes: loc.dayNotes(d),
      activities: d.activities.map((a) => {
        const alt = mine(a.alt)
        return {
          ...a,
          title: loc.title(a),
          placeName: loc.placeName(a),
          description: alt?.description || a.description,
          info: loc.info(a),
          notes: a.notes,
        }
      }),
    })),
  }
}
