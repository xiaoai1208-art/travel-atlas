import type { MessageKey } from '../../i18n/zh'
import { tripLength } from '../../lib/format'
import type { Category, Destination, Pace, PlanInput } from './types'

export type PlannerDraft = {
  destination: Destination | null
  startDate: string
  endDate: string
  travellers: string
  budget: string
  currency: string
  preferences: Category[]
  keywords: string
  pace: Pace
  /** Local times ("HH:MM") of landing on the first day and of the flight home, when known. */
  arriveAt: string
  leaveAt: string
  /** The first and last days are whole days (arriving the day before / leaving late at night). */
  edgeFull: boolean
}

export const emptyDraft = (): PlannerDraft => ({
  destination: null,
  startDate: '',
  endDate: '',
  travellers: '2',
  budget: '',
  currency: 'MYR',
  preferences: [],
  keywords: '',
  pace: 'moderate',
  arriveAt: '',
  leaveAt: '',
  edgeFull: false,
})

export type DraftErrors = Partial<Record<'destination' | 'startDate' | 'endDate' | 'travellers' | 'budget', MessageKey>>

export const MAX_PLAN_DAYS = 60

export function validateDraft(d: PlannerDraft): DraftErrors {
  const e: DraftErrors = {}
  if (!d.destination) e.destination = 'planner.dest.required'
  if (!d.startDate) e.startDate = 'form.required'
  if (!d.endDate) e.endDate = 'form.required'
  if (d.startDate && d.endDate && d.endDate < d.startDate) e.endDate = 'trip.form.endBeforeStart'
  if (d.startDate && d.endDate && d.endDate >= d.startDate && tripLength(d.startDate, d.endDate) > MAX_PLAN_DAYS) e.endDate = 'planner.form.tooLong'
  const n = Number(d.travellers)
  if (!Number.isInteger(n) || n < 1 || n > 100) e.travellers = 'trip.form.travellersRange'
  if (d.budget.trim() && (!Number.isFinite(Number(d.budget)) || Number(d.budget) < 0)) e.budget = 'form.nonNegative'
  return e
}

export function toInput(d: PlannerDraft): PlanInput {
  return {
    destination: d.destination!,
    startDate: d.startDate,
    endDate: d.endDate,
    travellers: Number(d.travellers),
    budget: d.budget.trim() ? Number(d.budget) : null,
    currency: d.currency,
    preferences: d.preferences,
    keywords: d.keywords
      .split(/[,，、;；\s]+/)
      .map((k) => k.trim())
      .filter(Boolean)
      .slice(0, 10),
    pace: d.pace,
    arriveAt: d.arriveAt || null,
    leaveAt: d.leaveAt || null,
    edgeDays: d.edgeFull ? 'full' : 'half',
  }
}
