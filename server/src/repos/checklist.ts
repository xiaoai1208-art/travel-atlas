import { randomUUID } from 'node:crypto'
import type { DB } from '../db/index.js'
import { AppError } from '../lib/errors.js'
import { getTrip } from './trips.js'

/** Trip preparation checklist: tasks by category, optionally assigned to a travel companion. */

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

type Row = { id: string; trip_id: string; title: string; category: string; assignee: string; done: number; position: number; created_at: string; updated_at: string }

const fromRow = (r: Row): ChecklistItem => ({
  id: r.id,
  tripId: r.trip_id,
  title: r.title,
  category: (CHECKLIST_CATEGORIES as readonly string[]).includes(r.category) ? (r.category as ChecklistCategory) : 'other',
  assignee: r.assignee,
  done: r.done === 1,
  position: r.position,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export function listChecklist(db: DB, tripId: string): ChecklistItem[] {
  getTrip(db, tripId)
  return (db.prepare('SELECT * FROM checklist_items WHERE trip_id = ? ORDER BY position, created_at').all(tripId) as Row[]).map((r) => fromRow({ ...r }))
}

function getItem(db: DB, tripId: string, id: string): ChecklistItem {
  const r = db.prepare('SELECT * FROM checklist_items WHERE id = ? AND trip_id = ?').get(id, tripId) as Row | undefined
  if (!r) throw new AppError(404, 'checklist_item_not_found', 'Checklist item not found')
  return fromRow({ ...r })
}

export type ChecklistInput = { title: string; category: ChecklistCategory; assignee?: string }

export function createChecklistItem(db: DB, tripId: string, input: ChecklistInput): ChecklistItem {
  getTrip(db, tripId)
  const max = (db.prepare('SELECT COALESCE(MAX(position), -1) AS m FROM checklist_items WHERE trip_id = ?').get(tripId) as { m: number }).m
  const id = randomUUID()
  const t = new Date().toISOString()
  db.prepare('INSERT INTO checklist_items (id, trip_id, title, category, assignee, done, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)').run(
    id,
    tripId,
    input.title.trim(),
    input.category,
    (input.assignee ?? '').trim(),
    max + 1,
    t,
    t,
  )
  return getItem(db, tripId, id)
}

export function updateChecklistItem(db: DB, tripId: string, id: string, patch: Partial<ChecklistInput & { done: boolean }>): ChecklistItem {
  const cur = getItem(db, tripId, id)
  const next = { ...cur, ...patch }
  db.prepare('UPDATE checklist_items SET title = ?, category = ?, assignee = ?, done = ?, updated_at = ? WHERE id = ? AND trip_id = ?').run(
    next.title.trim(),
    next.category,
    (next.assignee ?? '').trim(),
    next.done ? 1 : 0,
    new Date().toISOString(),
    id,
    tripId,
  )
  return getItem(db, tripId, id)
}

export function deleteChecklistItem(db: DB, tripId: string, id: string) {
  getItem(db, tripId, id)
  db.prepare('DELETE FROM checklist_items WHERE id = ? AND trip_id = ?').run(id, tripId)
}

/** Move an item one place up or down (positions are renumbered 0..n-1). */
export function moveChecklistItem(db: DB, tripId: string, id: string, dir: -1 | 1): ChecklistItem[] {
  const items = listChecklist(db, tripId)
  const i = items.findIndex((x) => x.id === id)
  if (i < 0) throw new AppError(404, 'checklist_item_not_found', 'Checklist item not found')
  const j = i + dir
  if (j >= 0 && j < items.length) [items[i], items[j]] = [items[j], items[i]]
  const upd = db.prepare('UPDATE checklist_items SET position = ? WHERE id = ?')
  db.transaction(() => items.forEach((x, k) => upd.run(k, x.id)))()
  return listChecklist(db, tripId)
}

/**
 * A starter list of common preparation tasks (written by the app, not data about the destination).
 * Items whose title already exists are skipped, so adding it twice does not duplicate anything.
 */
/** Items marked `true` only matter when leaving the country (skipped for a domestic trip). */
const TEMPLATE: Record<'zh' | 'en', Array<[ChecklistCategory, string, boolean?]>> = {
  zh: [
    ['documents', '护照（检查有效期是否超过 6 个月）', true],
    ['documents', '签证或入境许可', true],
    ['documents', '证件复印件 / 照片备份'],
    ['bookings', '机票确认单'],
    ['bookings', '住宿预订确认'],
    ['bookings', '旅行保险'],
    ['money', '当地货币或可用的银行卡', true],
    ['money', '告知银行出境刷卡', true],
    ['health', '常用药品'],
    ['electronics', '手机充电器和充电宝'],
    ['electronics', '转换插头', true],
    ['electronics', '当地 SIM 卡或漫游 / eSIM', true],
    ['packing', '换洗衣物（按天气准备）'],
    ['packing', '洗漱用品'],
    ['todo', '查看目的地天气预报'],
    ['todo', '离线地图和行程下载到手机'],
  ],
  en: [
    ['documents', 'Passport (valid for 6+ months)', true],
    ['documents', 'Visa or entry permit', true],
    ['documents', 'Copies / photos of documents'],
    ['bookings', 'Flight confirmation'],
    ['bookings', 'Accommodation booking'],
    ['bookings', 'Travel insurance'],
    ['money', 'Local cash or a card that works abroad', true],
    ['money', 'Tell your bank you are travelling', true],
    ['health', 'Personal medicines'],
    ['electronics', 'Phone charger and power bank'],
    ['electronics', 'Plug adapter', true],
    ['electronics', 'Local SIM, roaming or eSIM', true],
    ['packing', 'Clothes for the forecast weather'],
    ['packing', 'Toiletries'],
    ['todo', 'Check the weather forecast'],
    ['todo', 'Download offline maps and the itinerary'],
  ],
}

export function addChecklistTemplate(db: DB, tripId: string, lang: 'zh' | 'en', opts: { domestic?: boolean } = {}): { added: number; items: ChecklistItem[] } {
  const existing = new Set(listChecklist(db, tripId).map((x) => x.title.trim().toLowerCase()))
  // The same item in the other language counts as already there.
  const other = TEMPLATE[lang === 'zh' ? 'en' : 'zh']
  let added = 0
  db.transaction(() => {
    for (const [i, [category, title, abroad]] of TEMPLATE[lang].entries()) {
      if (abroad && opts.domestic) continue
      if (existing.has(title.toLowerCase()) || existing.has((other[i]?.[1] ?? '').toLowerCase())) continue
      createChecklistItem(db, tripId, { title, category })
      added++
    }
  })()
  return { added, items: listChecklist(db, tripId) }
}
