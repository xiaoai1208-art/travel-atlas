import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { SelectField } from '../../components/ui/Field'
import { useI18n } from '../../i18n/I18nProvider'
import { formatDate, todayIso } from '../../lib/format'
import { useTrips } from './queries'
import { useLocalizedTripText } from './useLocalized'
import type { TripSummary } from './types'
import { countryParam } from './countries'

/** Default trip: the next or current one, otherwise the most recent. */
function defaultTrip(trips: TripSummary[]): TripSummary | undefined {
  const today = todayIso()
  return (
    trips.filter((t) => t.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate))[0] ??
    [...trips].sort((a, b) => b.startDate.localeCompare(a.startDate))[0]
  )
}

/** "Choose trip" select bound to ?trip= in the URL, so links like /budget?trip=… open the right trip. */
export function useSelectedTrip() {
  const trips = useTrips()
  const [params, setParams] = useSearchParams()
  const wanted = params.get('trip')
  const list = trips.data ?? []
  const selected = list.find((t) => t.id === wanted) ?? (trips.data ? defaultTrip(list) : undefined)
  useEffect(() => {
    if (selected && selected.id !== wanted) setParams({ trip: selected.id }, { replace: true })
  }, [selected, wanted, setParams])
  return { trips, selected, select: (id: string) => setParams({ trip: id }, { replace: true }) }
}

/** A trip in a <select>, its name in the reader's language. */
export function TripOption({ trip }: { trip: Pick<TripSummary, 'id' | 'name' | 'destinationName' | 'countryCode'> & Partial<Pick<TripSummary, 'countryCodes' | 'startDate' | 'endDate'>> }) {
  const { lang } = useI18n()
  const text = useLocalizedTripText(trip.name, trip.destinationName, countryParam(trip))
  // Dates too: two trips can have the same name.
  const when = trip.startDate ? ` (${formatDate(trip.startDate, lang, { month: 'short', day: 'numeric' })}${trip.endDate && trip.endDate !== trip.startDate ? `–${formatDate(trip.endDate, lang, { month: 'short', day: 'numeric' })}` : ''})` : ''
  return <option value={trip.id}>{text.name}{when}</option>
}

export function TripPicker({ trips, value, onChange }: { trips: TripSummary[]; value: string; onChange: (id: string) => void }) {
  const { t } = useI18n()
  return (
    <SelectField label={t('budget.chooseTrip')} value={value} onChange={(e) => onChange(e.target.value)} wrapperClassName="max-w-xs">
      {trips.map((trip) => (
        <TripOption key={trip.id} trip={trip} />
      ))}
    </SelectField>
  )
}
