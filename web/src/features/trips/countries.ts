/** A trip can cross borders (Tokyo, then Seoul): its countries in visiting order, the main one first. */
type WithCountries = { countryCode: string | null; countryCodes?: string[] | null }

export function tripCountries(trip: WithCountries | null | undefined): string[] {
  if (!trip) return []
  if (trip.countryCodes?.length) return trip.countryCodes
  return trip.countryCode ? [trip.countryCode] : []
}

/** The countries for a name lookup ("JP,KR"), or null when the trip has none. */
export function countryParam(trip: WithCountries | null | undefined): string | null {
  return tripCountries(trip).join(',') || null
}
