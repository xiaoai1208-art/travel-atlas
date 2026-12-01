export const CHECKLIST_CATEGORIES = ['documents', 'bookings', 'packing', 'health', 'electronics', 'money', 'todo', 'other'] as const
export type ChecklistCategory = (typeof CHECKLIST_CATEGORIES)[number]

export type ChecklistItem = {
  id: string
  tripId: string
  title: string
  category: ChecklistCategory
  assignee: string
  done: boolean
  position: number
  createdAt: string
  updatedAt: string
}
