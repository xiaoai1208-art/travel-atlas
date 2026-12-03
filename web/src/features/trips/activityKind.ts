import type { Activity } from './types'

export type ActivityKind = 'visit' | 'meal' | 'stay' | 'transfer'

/**
 * What an activity is, for icons on maps and in the handbook. Meals and stays are recognised by how
 * the app names them ("午餐 · …", "住宿：…") and by restaurants added from OpenStreetMap.
 */
export function activityKind(a: Pick<Activity, 'title' | 'sourceProvider'> & Partial<Pick<Activity, 'transportMode' | 'latlng'>>): ActivityKind {
  // The planner's "drive / fly to the next city" entry has a mode but no place.
  if ((a.transportMode === 'drive' || a.transportMode === 'flight') && !a.latlng) return 'transfer'
  if (a.title.startsWith('住宿：') || a.title.startsWith('Stay:')) return 'stay'
  if (/^(午餐|晚餐|早餐|Lunch|Dinner|Breakfast)/.test(a.title)) return 'meal'
  if (a.sourceProvider === 'geoapify') return 'meal'
  return 'visit'
}
