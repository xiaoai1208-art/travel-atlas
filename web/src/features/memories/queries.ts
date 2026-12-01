import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Archive, Memory, Photo } from './types'

export function useMemories() {
  return useQuery({ queryKey: ['memories'], queryFn: () => api<{ memories: Memory[] }>('/memories').then((r) => r.memories) })
}

export function useArchive() {
  return useQuery({ queryKey: ['archive'], queryFn: () => api<Archive>('/archive') })
}

export function useMemoryMutations() {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['memories'] })
    void qc.invalidateQueries({ queryKey: ['archive'] })
  }
  return {
    create: useMutation({
      mutationFn: (v: { tripId: string | null; title: string; date: string; body: string; rating: number | null; files: File[] }) => {
        const form = new FormData()
        if (v.tripId) form.append('tripId', v.tripId)
        form.append('title', v.title)
        if (v.date) form.append('date', v.date)
        form.append('body', v.body)
        if (v.rating) form.append('rating', String(v.rating))
        for (const f of v.files) form.append('photos', f, f.name)
        return api<Memory>('/memories', { method: 'POST', body: form })
      },
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: ({ id, ...patch }: { id: string; tripId?: string | null; title?: string; date?: string | null; body?: string; rating?: number | null }) =>
        api<Memory>(`/memories/${id}`, { method: 'PATCH', body: patch }),
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: (id: string) => api<void>(`/memories/${id}`, { method: 'DELETE' }), onSuccess: refresh }),
    addPhotos: useMutation({
      mutationFn: ({ id, files }: { id: string; files: File[] }) => {
        const form = new FormData()
        for (const f of files) form.append('photos', f, f.name)
        return api<{ photos: Photo[] }>(`/memories/${id}/photos`, { method: 'POST', body: form })
      },
      onSuccess: refresh,
    }),
    caption: useMutation({
      mutationFn: ({ id, caption }: { id: string; caption: string }) => api<Photo>(`/photos/${id}`, { method: 'PATCH', body: { caption } }),
      onSuccess: refresh,
    }),
    removePhoto: useMutation({ mutationFn: (id: string) => api<void>(`/photos/${id}`, { method: 'DELETE' }), onSuccess: refresh }),
    setVisited: useMutation({
      mutationFn: (codes: string[]) => api<{ manual: string[] }>('/archive/visited', { method: 'PUT', body: { codes } }),
      onSuccess: refresh,
    }),
  }
}
