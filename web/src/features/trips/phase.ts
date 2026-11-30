import type { MessageKey } from '../../i18n/zh'
import { todayIso } from '../../lib/format'
import type { Trip } from './types'

export type TripPhase = 'planning' | 'ongoing' | 'completed'

/** Derived from the dates, so a trip moves to "ongoing" / "completed" by itself. */
export function tripPhase(trip: Pick<Trip, 'startDate' | 'endDate'>): TripPhase {
  const today = todayIso()
  if (today < trip.startDate) return 'planning'
  if (today > trip.endDate) return 'completed'
  return 'ongoing'
}

export const phaseLabel: Record<TripPhase, MessageKey> = {
  planning: 'trip.phase.planning',
  ongoing: 'trip.phase.ongoing',
  completed: 'trip.phase.completed',
}
