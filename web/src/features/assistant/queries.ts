import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { AssistantStatus, Conversation, ConversationSummary } from './types'

export function useAssistantStatus() {
  return useQuery({ queryKey: ['assistant', 'status'], queryFn: () => api<AssistantStatus>('/assistant/status'), staleTime: 30_000 })
}

export function useConversations() {
  return useQuery({ queryKey: ['assistant', 'conversations'], queryFn: () => api<{ conversations: ConversationSummary[] }>('/assistant/conversations').then((r) => r.conversations) })
}

export function useConversation(id: string | null) {
  return useQuery({
    queryKey: ['assistant', 'conversation', id],
    queryFn: () => api<Conversation>(`/assistant/conversations/${id}`),
    enabled: Boolean(id),
    // Came back while a reply is still being made: look again until it is there (no refresh needed).
    refetchInterval: (q) => (q.state.data?.busy ? 3000 : false),
  })
}

export function useCreateConversation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (lang: 'zh' | 'en') => api<Conversation>('/assistant/conversations', { method: 'POST', body: { lang } }),
    onSuccess: (c) => {
      qc.setQueryData(['assistant', 'conversation', c.id], c)
      void qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] })
    },
  })
}

/** After this the page stops waiting (the server may still finish: the conversation is checked again). */
export const SEND_TIMEOUT_MS = 10 * 60_000

export function useSendMessage() {
  const qc = useQueryClient()
  return useMutation({
    // Planning a long multi-city trip can take a few minutes; never wait for ever.
    mutationFn: ({ id, ...body }: { id: string; text: string; lang: 'zh' | 'en' }) =>
      api<Conversation>(`/assistant/conversations/${id}/messages`, { method: 'POST', body, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) }),
    onSuccess: (c) => {
      qc.setQueryData(['assistant', 'conversation', c.id], c)
      void qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] })
      void qc.invalidateQueries({ queryKey: ['assistant', 'status'] })
      void qc.invalidateQueries({ queryKey: ['plans'] })
    },
  })
}

export function useDeleteConversation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/assistant/conversations/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] }),
  })
}
