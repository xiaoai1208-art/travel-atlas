import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { BudgetSummary, ExpenseInput, FxResult } from './types'

export function useBudget(tripId: string | null) {
  return useQuery({ queryKey: ['budget', tripId], queryFn: () => api<BudgetSummary>(`/trips/${tripId}/budget`), enabled: Boolean(tripId) })
}

function useRefresh(tripId: string) {
  const qc = useQueryClient()
  return () => void qc.invalidateQueries({ queryKey: ['budget', tripId] })
}

export function useAddExpense(tripId: string) {
  const refresh = useRefresh(tripId)
  return useMutation({ mutationFn: (input: ExpenseInput) => api(`/trips/${tripId}/expenses`, { method: 'POST', body: input }), onSuccess: refresh })
}

export function useUpdateExpense(tripId: string) {
  const refresh = useRefresh(tripId)
  return useMutation({
    mutationFn: ({ id, ...patch }: Partial<ExpenseInput> & { id: string }) => api(`/trips/${tripId}/expenses/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: refresh,
  })
}

export function useDeleteExpense(tripId: string) {
  const refresh = useRefresh(tripId)
  return useMutation({ mutationFn: (id: string) => api<void>(`/trips/${tripId}/expenses/${id}`, { method: 'DELETE' }), onSuccess: refresh })
}

export function useReconvert(tripId: string) {
  const refresh = useRefresh(tripId)
  return useMutation({ mutationFn: () => api<{ updated: number; failed: number }>(`/trips/${tripId}/expenses/reconvert`, { method: 'POST', body: {} }), onSuccess: refresh })
}

export function convert(amount: number, from: string, to: string, date?: string) {
  return api<FxResult>(`/fx/convert?amount=${amount}&from=${from}&to=${to}${date ? `&date=${date}` : ''}`)
}
