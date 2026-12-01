import type { MessageKey } from '../../i18n/zh'
import { todayIso, tripLength } from '../../lib/format'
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

/** "还有 12 天出发" / "第 3 天，共 5 天" / "已结束 4 天" — counted in whole calendar days. */
export function tripCountdown(trip: Pick<Trip, 'startDate' | 'endDate'>): { key: MessageKey; n: number; total?: number } {
  const today = todayIso()
  const phase = tripPhase(trip)
  if (phase === 'planning') return { key: 'trips.countdown.until', n: tripLength(today, trip.startDate) - 1 }
  if (phase === 'ongoing') return { key: 'trips.countdown.day', n: tripLength(trip.startDate, today), total: tripLength(trip.startDate, trip.endDate) }
  return { key: 'trips.countdown.ago', n: tripLength(trip.endDate, today) - 1 }
}
