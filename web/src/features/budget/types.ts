export const EXPENSE_CATEGORIES = ['flights', 'accommodation', 'food', 'transport', 'attractions', 'shopping', 'other'] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

export type Expense = {
  id: string
  tripId: string
  title: string
  category: ExpenseCategory
  payer: string
  spentOn: string | null
  planned: number | null
  actual: number | null
  currency: string
  fx: { rate: number; date: string; provider: string; target: string } | null
  shared: boolean
  notes: string
  createdAt: string
  updatedAt: string
  plannedInTrip: number | null
  actualInTrip: number | null
  converted: 'same' | 'rate' | 'missing'
  /** A cost typed on an itinerary activity (hotel, flight, ticket): planned, edited in the itinerary. */
  fromItinerary?: boolean
}

/** Who pays whom so the shared costs come out even (server: repos/expenses.ts settle). */
export type Settlement = {
  share: number
  people: Array<{ name: string; paid: number; balance: number }>
  transfers: Array<{ from: string; to: string; amount: number }>
  unnamed: number
}

export type ExpenseInput = {
  title: string
  category: ExpenseCategory
  payer: string
  spentOn: string | null
  planned: number | null
  actual: number | null
  currency: string
  shared: boolean
  notes: string
}

export type BudgetSummary = {
  tripId: string
  currency: string
  budget: number | null
  travellers: number
  days: number
  plannedTotal: number
  actualTotal: number
  remaining: number | null
  forecastTotal: number
  perPerson: number
  perDay: number
  byCategory: Array<{ category: ExpenseCategory; planned: number; actual: number }>
  byDay: Array<{ date: string | null; actual: number; planned: number }>
  byPayer: Array<{ payer: string; paid: number }>
  sharedTotal: number
  settlement: Settlement | null
  unconverted: number
  stale: number
  expenses: Expense[]
}

export type FxResult = { amount: number; from: string; to: string; result: number; rate: { rate: number; date: string; provider: string } }
