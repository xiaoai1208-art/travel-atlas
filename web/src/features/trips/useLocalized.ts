import { useQueries, useQuery } from '@tanstack/react-query'
import { useI18n } from '../../i18n/I18nProvider'
import { api } from '../../lib/api'
import { joinTripName, localizeNotes, localizeTitle, splitTripName } from './localize'
import type { Activity, TripDay, TripDetail } from './types'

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

/** Activities the app wrote (titles, notes, Wikidata place names) in the reader's language. */
export function useActivityLocalizer(days: TripDay[] | undefined) {
  const { lang } = useI18n()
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
  return {
    title: (a: Activity) => localizeTitle(a.title, lang, placeFor(a)),
    placeName: (a: Activity) => placeFor(a) ?? a.placeName,
    notes: (text: string) => localizeNotes(text, lang),
  }
}

/** A read-only copy of the trip with the app's own text in the reader's language (for the handbook). */
export function useLocalizedTrip(trip: TripDetail | undefined): TripDetail | undefined {
  const { lang } = useI18n()
  const text = useLocalizedTripText(trip?.name ?? '', trip?.destinationName ?? '', trip?.countryCode ?? null)
  const loc = useActivityLocalizer(trip?.days)
  if (!trip) return trip
  return {
    ...trip,
    name: text.name,
    destinationName: text.destination,
    notes: trip.notes ? localizeNotes(trip.notes, lang) : trip.notes,
    days: trip.days.map((d) => ({
      ...d,
      notes: d.notes ? localizeNotes(d.notes, lang) : d.notes,
      activities: d.activities.map((a) => ({ ...a, title: loc.title(a), placeName: loc.placeName(a), notes: a.notes ? loc.notes(a.notes) : a.notes })),
    })),
  }
}
