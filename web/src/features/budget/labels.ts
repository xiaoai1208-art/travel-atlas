import type { MessageKey } from '../../i18n/zh'
import type { ExpenseCategory } from './types'

export const expenseCategoryLabel: Record<ExpenseCategory, MessageKey> = {
  flights: 'budget.cat.flights',
  accommodation: 'budget.cat.accommodation',
  food: 'budget.cat.food',
  transport: 'budget.cat.transport',
  attractions: 'budget.cat.attractions',
  shopping: 'budget.cat.shopping',
  other: 'budget.cat.other',
}

/**
 * Fixed colour per category (never by rank), checked with the dataviz palette validator:
 * lightness band, chroma, colour-blind separation and normal-vision separation all pass on white.
 * Orange and yellow are below 3:1 against white, so every slice is also labelled in text.
 */
export const expenseCategoryColor: Record<ExpenseCategory, string> = {
  flights: '#2f6fb3',
  accommodation: '#e07b39',
  food: '#139c86',
  transport: '#d9a21b',
  attractions: '#c45a8e',
  shopping: '#2e7d32',
  other: '#6a4fc7',
}
