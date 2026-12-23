import type { Activity } from './types'

export type ActivityKind = 'visit' | 'meal' | 'stay' | 'transfer'

/**
 * What an activity is, for icons on maps and in the handbook. Meals and stays are recognised by how
 * the app names them ("午餐 · …", "住宿：…") and by restaurants added from OpenStreetMap.
 */
export function activityKind(a: Pick<Activity, 'title' | 'sourceProvider'> & Partial<Pick<Activity, 'transportMode' | 'latlng' | 'durationMin'>>): ActivityKind {
  // The planner's "drive / fly to the next city" entry has a mode but no place.
  // ("other" is the planner's long ground leg: flight / night train / bus to compare.)
  if ((a.transportMode === 'drive' || a.transportMode === 'flight' || a.transportMode === 'other' || a.transportMode === 'transit' || a.transportMode === 'taxi') && !a.latlng)
    return 'transfer'
  if (a.title.startsWith('住宿：') || a.title.startsWith('Stay:')) return 'stay'
  if (/^(午餐|晚餐|早餐|Lunch|Dinner|Breakfast)/.test(a.title)) return 'meal'
  // Places added from the trip's 吃 / 住 / 玩 tabs come from Geoapify: food is a meal, sights are stops
  // ("geoapify:sight"; older ones are told apart by their 60-minute default length).
  if (a.sourceProvider === 'geoapify') return 'durationMin' in a && a.durationMin === 60 ? 'visit' : 'meal'
  return 'visit'
}
