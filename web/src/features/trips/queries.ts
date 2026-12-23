import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, limited } from '../../lib/api'
import type { Activity, ActivityInput, DayLeg, TripDetail, TripInput, TripSummary } from './types'
import type { PlanCheck } from '../planner/types'

export function useTrips() {
  return useQuery({ queryKey: ['trips'], queryFn: () => api<{ trips: TripSummary[] }>('/trips').then((r) => r.trips) })
}

export function useTrip(id: string) {
  return useQuery({ queryKey: ['trip', id], queryFn: () => api<{ trip: TripDetail }>(`/trips/${id}`).then((r) => r.trip) })
}

/** The planner's "before you go" check for a trip made from a plan (empty otherwise). */
export function useTripChecks(id: string) {
  return useQuery({ queryKey: ['trip', id, 'checks'], queryFn: () => api<{ checks: PlanCheck[]; planUpdatedAt: string | null }>(`/trips/${id}/checks`) })
}

/** Each place's name and address as written locally (for a taxi driver); cached on the server. */
export function useLocalNames(tripId: string) {
  return useQuery({
    queryKey: ['trip', tripId, 'local-names'],
    queryFn: () => api<{ places: Record<string, { name: string | null; address: string | null }> }>(`/trips/${tripId}/local-names`),
    staleTime: 60 * 60_000,
    retry: 1,
  })
}

/** Two days' directions at a time: they are slow, and must leave connections free for maps and photos. */
const directionsSlot = limited(2)

/** Directions between the places of one day (public transport looked up live, cached on the server for a week). */
export function useDayDirections(tripId: string, dayId: string, enabled = true) {
  return useQuery({
    queryKey: ['trip', tripId, 'directions', dayId],
    queryFn: () => directionsSlot(() => api<{ legs: DayLeg[]; hasStay: boolean }>(`/trips/${tripId}/days/${dayId}/directions`)),
    enabled,
    staleTime: 60 * 60_000,
    retry: 1,
  })
}

/** Shared invalidation after any change to a trip. */
function useRefresh(id?: string) {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['trips'] })
    if (id) void qc.invalidateQueries({ queryKey: ['trip', id] })
  }
}

export function useCreateTrip() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (input: TripInput) => api<{ trip: TripDetail }>('/trips', { method: 'POST', body: input }).then((r) => r.trip),
    onSuccess: refresh,
  })
}

export function useUpdateTrip(id: string) {
  const qc = useQueryClient()
  const refresh = useRefresh(id)
  return useMutation({
    mutationFn: (patch: Partial<TripInput>) => api<{ trip: TripDetail; movedActivities: number }>(`/trips/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: (r) => {
      qc.setQueryData(['trip', id], r.trip)
      refresh()
    },
  })
}

export function useDeleteTrip() {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (id: string) => api<void>(`/trips/${id}`, { method: 'DELETE' }), onSuccess: refresh })
}

export function useAddActivity(tripId: string) {
  const refresh = useRefresh(tripId)
  return useMutation({
    mutationFn: ({ dayId, input }: { dayId: string; input: ActivityInput }) =>
      api<{ activity: Activity }>(`/trips/${tripId}/days/${dayId}/activities`, { method: 'POST', body: input }).then((r) => r.activity),
    onSuccess: refresh,
  })
}

/** Plain async function for autosave (no cache refresh on every keystroke). */
export function patchActivity(tripId: string, activityId: string, patch: ActivityInput) {
  return api<{ activity: Activity }>(`/trips/${tripId}/activities/${activityId}`, { method: 'PATCH', body: patch }).then((r) => r.activity)
}

export function useMoveActivity(tripId: string) {
  const qc = useQueryClient()
  const refresh = useRefresh(tripId)
  return useMutation({
    mutationFn: ({ activityId, dayId, index }: { activityId: string; dayId: string; index: number }) =>
      api<{ trip: TripDetail }>(`/trips/${tripId}/activities/${activityId}/move`, { method: 'POST', body: { dayId, index } }).then((r) => r.trip),
    onSuccess: (trip) => {
      qc.setQueryData(['trip', tripId], trip)
      refresh()
    },
  })
}

export function useDeleteActivity(tripId: string) {
  const refresh = useRefresh(tripId)
  return useMutation({ mutationFn: (activityId: string) => api<void>(`/trips/${tripId}/activities/${activityId}`, { method: 'DELETE' }), onSuccess: refresh })
}

export function patchTripNotes(tripId: string, notes: string) {
  return api(`/trips/${tripId}`, { method: 'PATCH', body: { notes } })
}

export function patchDayNotes(tripId: string, dayId: string, notes: string) {
  return api<void>(`/trips/${tripId}/days/${dayId}`, { method: 'PATCH', body: { notes } })
}
