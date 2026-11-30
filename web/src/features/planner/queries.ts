import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { CityResult, PlanInput, PlanSummary, PlanView } from './types'

export function searchCities(q: string, lang: 'zh' | 'en') {
  return api<{ results: CityResult[] }>(`/geo/cities?q=${encodeURIComponent(q)}&lang=${lang}`).then((r) => r.results)
}

export function usePlans() {
  return useQuery({ queryKey: ['plans'], queryFn: () => api<{ plans: PlanSummary[] }>('/planner/plans').then((r) => r.plans) })
}

export function usePlan(id: string) {
  return useQuery({ queryKey: ['plan', id], queryFn: () => api<PlanView>(`/planner/plans/${id}`) })
}

export function useCreatePlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: PlanInput) => api<PlanView>('/planner/plans', { method: 'POST', body: input }),
    onSuccess: (p) => {
      qc.setQueryData(['plan', p.id], p)
      void qc.invalidateQueries({ queryKey: ['plans'] })
    },
  })
}

function useSetPlan(id: string) {
  const qc = useQueryClient()
  return (p: PlanView) => qc.setQueryData(['plan', id], p)
}

export function useRegenerateDay(id: string) {
  const set = useSetPlan(id)
  return useMutation({
    mutationFn: ({ day, variant }: { day: number; variant: number }) => api<PlanView>(`/planner/plans/${id}/days/${day}/regenerate`, { method: 'POST', body: { variant } }),
    onSuccess: set,
  })
}

export function useEditPlan(id: string) {
  const set = useSetPlan(id)
  return useMutation({
    mutationFn: (visitsByDay: string[][]) => api<PlanView>(`/planner/plans/${id}/days`, { method: 'PUT', body: { visitsByDay } }),
    onSuccess: set,
  })
}

export function useApplyPlan(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { lang: 'zh' | 'en'; name?: string }) => api<{ tripId: string }>(`/planner/plans/${id}/apply`, { method: 'POST', body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['plan', id] })
      void qc.invalidateQueries({ queryKey: ['plans'] })
      void qc.invalidateQueries({ queryKey: ['trips'] })
    },
  })
}

export function useDeletePlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/planner/plans/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['plans'] }),
  })
}
