import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { ChecklistCategory, ChecklistItem } from './types'

const key = (tripId: string | null) => ['checklist', tripId]

export function useChecklist(tripId: string | null) {
  return useQuery({ queryKey: key(tripId), queryFn: () => api<{ items: ChecklistItem[] }>(`/trips/${tripId}/checklist`).then((r) => r.items), enabled: Boolean(tripId) })
}

export function useChecklistMutations(tripId: string) {
  const qc = useQueryClient()
  const refresh = () => void qc.invalidateQueries({ queryKey: key(tripId) })
  const setItems = (items: ChecklistItem[]) => qc.setQueryData(key(tripId), items)
  return {
    add: useMutation({
      mutationFn: (input: { title: string; category: ChecklistCategory; assignee: string }) => api<ChecklistItem>(`/trips/${tripId}/checklist`, { method: 'POST', body: input }),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: ({ id, ...patch }: { id: string; title?: string; category?: ChecklistCategory; assignee?: string; done?: boolean }) =>
        api<ChecklistItem>(`/trips/${tripId}/checklist/${id}`, { method: 'PATCH', body: patch }),
      // Tick boxes respond immediately; the server answer confirms it.
      onMutate: ({ id, ...patch }) => {
        const prev = qc.getQueryData<ChecklistItem[]>(key(tripId))
        if (prev) setItems(prev.map((x) => (x.id === id ? { ...x, ...patch } : x)))
        return { prev }
      },
      onError: (_e, _v, ctx) => ctx?.prev && setItems(ctx.prev),
      onSettled: refresh,
    }),
    move: useMutation({
      mutationFn: ({ id, dir }: { id: string; dir: -1 | 1 }) => api<{ items: ChecklistItem[] }>(`/trips/${tripId}/checklist/${id}/move`, { method: 'POST', body: { dir } }),
      onSuccess: (r) => setItems(r.items),
    }),
    remove: useMutation({ mutationFn: (id: string) => api<void>(`/trips/${tripId}/checklist/${id}`, { method: 'DELETE' }), onSuccess: refresh }),
    template: useMutation({
      mutationFn: ({ lang, domestic }: { lang: 'zh' | 'en'; domestic: boolean }) =>
        api<{ added: number; items: ChecklistItem[] }>(`/trips/${tripId}/checklist/template`, { method: 'POST', body: { lang, domestic } }),
      onSuccess: (r) => setItems(r.items),
    }),
  }
}
