import type { MessageKey } from '../../i18n/zh'

/** adminOnly: shown only to the administrator (the first account). */
export type NavItem = { to: string; label: MessageKey; adminOnly?: boolean }

/** Primary links shown directly in the top bar. */
export const primaryNav: NavItem[] = [
  { to: '/', label: 'nav.home' },
  { to: '/explore', label: 'nav.explore' },
  { to: '/trips', label: 'nav.trips' },
  { to: '/planner', label: 'nav.planner' },
]

/** Links grouped under the “更多” dropdown. */
export const moreNav: NavItem[] = [
  { to: '/guides', label: 'nav.guides' },
  { to: '/budget', label: 'nav.budget' },
  { to: '/checklist', label: 'nav.checklist' },
  { to: '/memories', label: 'nav.memories' },
  { to: '/handbook', label: 'nav.handbook' },
  { to: '/data', label: 'nav.data', adminOnly: true },
]

export const footerExplore: NavItem[] = [
  { to: '/explore', label: 'nav.explore' },
  { to: '/guides', label: 'nav.guides' },
  { to: '/planner', label: 'nav.planner' },
]

export const footerManage: NavItem[] = [
  { to: '/trips', label: 'nav.trips' },
  { to: '/budget', label: 'nav.budget' },
  { to: '/checklist', label: 'nav.checklist' },
  { to: '/memories', label: 'nav.memories' },
  { to: '/handbook', label: 'nav.handbook' },
]
