import type { MessageKey } from '../../i18n/zh'
import type { Category, DayWarning, Pace, PlanWarning } from './types'

export const categoryLabel: Record<Category, MessageKey> = {
  history: 'planner.cat.history',
  nature: 'planner.cat.nature',
  shopping: 'planner.cat.shopping',
  food: 'planner.cat.food',
  architecture: 'planner.cat.architecture',
  museums: 'planner.cat.museums',
  family: 'planner.cat.family',
  relaxation: 'planner.cat.relaxation',
  adventure: 'planner.cat.adventure',
}

export const paceLabel: Record<Pace, MessageKey> = { relaxed: 'planner.pace.relaxed', moderate: 'planner.pace.moderate', intensive: 'planner.pace.intensive' }
export const paceHint: Record<Pace, MessageKey> = { relaxed: 'planner.pace.relaxedHint', moderate: 'planner.pace.moderateHint', intensive: 'planner.pace.intensiveHint' }

export const dayWarningLabel: Record<DayWarning, MessageKey> = {
  long_distance: 'planner.warn.long_distance',
  rain_outdoor: 'planner.warn.rain_outdoor',
  trimmed: 'planner.warn.trimmed',
  museum_late: 'planner.warn.museum_late',
  few_places: 'planner.warn.few_places',
  late_finish: 'planner.warn.late_finish',
  city_transfer: 'planner.warn.city_transfer',
  after_dark: 'planner.warn.after_dark',
  empty_city: 'planner.warn.empty_city',
  heat: 'planner.warn.heat',
  closed_then: 'planner.warn.closed_then',
  too_far: 'planner.warn.too_far',
}

export const planWarningLabel: Record<PlanWarning, MessageKey> = {
  forecast_partial: 'planner.warn.forecast_partial',
  forecast_failed: 'planner.warn.forecast_failed',
  forecast_none: 'planner.warn.forecast_none',
  few_candidates: 'planner.warn.few_candidates',
  no_candidates: 'planner.warn.no_candidates',
}
