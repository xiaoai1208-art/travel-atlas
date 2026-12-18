import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isOpenDuring } from '../src/planner/openingHours.ts'
test('OpenStreetMap opening hours: common forms read, unknown forms give null', () => {
  // 2026-12-08 is a Tuesday
  const tue = '2026-12-08', mon = '2026-12-07', sat = '2026-12-12'
  assert.equal(isOpenDuring('Tu-Su 12:00-21:30', tue, 12 * 60, 13 * 60), true)
  assert.equal(isOpenDuring('Tu-Su 12:00-21:30', mon, 12 * 60, 13 * 60), false)
  assert.equal(isOpenDuring('Th-Su 11:30-14:30,17:00-22:00', tue, 12 * 60, 13 * 60), false)
  assert.equal(isOpenDuring('Th-Su 11:30-14:30,17:00-22:00', sat, 18 * 60, 19 * 60), true)
  assert.equal(isOpenDuring('Th-Su 11:30-14:30,17:00-22:00', sat, 15 * 60, 16 * 60), false)
  assert.equal(isOpenDuring('Mo-Su 17:00-06:00', tue, 19 * 60, 20 * 60), true)
  assert.equal(isOpenDuring('Fr-Tu 07:00-12:00', tue, 12 * 60, 13 * 60), false)
  assert.equal(isOpenDuring('Mo-Su,PH 15:00-01:00', tue, 18 * 60, 19 * 60), true)
  assert.equal(isOpenDuring('Su,We-Sa,Mo 12:00-22:00; Tu 09:00-18:00', tue, 18 * 60 + 30, 19 * 60 + 30), false)
  assert.equal(isOpenDuring('Su,We-Sa,Mo 12:00-22:00; Tu 09:00-18:00', mon, 18 * 60 + 30, 19 * 60 + 30), true)
  assert.equal(isOpenDuring('Mo-Fr 08:00-17:00; Sa off', sat, 12 * 60, 13 * 60), false)
  assert.equal(isOpenDuring('24/7', tue, 1, 2), true)
  assert.equal(isOpenDuring('11:00-22:00', tue, 12 * 60, 13 * 60), true)
  assert.equal(isOpenDuring('Mo-Fr 09:00-17:00; PH off', tue, 12 * 60, 13 * 60), true)
  // Seasons: closed outside them (a December Tuesday is not in Jan-Mar), the times apply inside.
  assert.equal(isOpenDuring('Jan-Mar Mo-Fr 09:00-17:00', tue, 12 * 60, 13 * 60), false)
  assert.equal(isOpenDuring('Jan-Mar Mo-Fr 09:00-17:00', '2027-02-02', 12 * 60, 13 * 60), true)
  assert.equal(isOpenDuring('Nov-Feb 10:00-16:00', tue, 12 * 60, 13 * 60), true, 'a season across the new year')
  // Linnanmäki as recorded in OpenStreetMap: open only some autumn weekends — closed on 21 December.
  const linnanmaki = 'Aug 31-Sep 13 Sa 13:00-21:00; Aug 31-Sep 13 Su 13:00-20:00; Sep 14-Oct 04 Sa 13:00-21:00; Oct 05-11 Sa-Su 13:00-22:00; Oct 12-18 Mo-Su 13:00-22:00'
  assert.equal(isOpenDuring(linnanmaki, '2027-12-21', 12 * 60, 13 * 60), false)
  assert.equal(isOpenDuring(linnanmaki, '2027-10-14', 14 * 60, 15 * 60), true)
  // A dated closure and public holidays.
  assert.equal(isOpenDuring('Mo-Su 10:00-18:00; Dec 25 off', '2027-12-25', 12 * 60, 13 * 60), false)
  assert.equal(isOpenDuring('Mo-Su 10:00-18:00; Dec 25 off', '2027-12-23', 12 * 60, 13 * 60), true)
  assert.equal(isOpenDuring('Mo-Fr 09:00-17:00; PH off', tue, 12 * 60, 13 * 60, true), false, 'closed on a public holiday')
  assert.equal(isOpenDuring('Mo-Fr 09:00-17:00 "by appointment"', tue, 12 * 60, 13 * 60), null)
  assert.equal(isOpenDuring(null, tue, 1, 2), null)
  assert.equal(isOpenDuring('Fr 18:00-02:00', sat, 60, 90), true)
  assert.equal(isOpenDuring('Th-Tu 07:30-15:30, 17:30-21:30; We 00:00-24:00', tue, 18 * 60, 19 * 60), true)
})

test('meal suggestions skip restaurants that are closed at that time', async () => {
  const { scheduleDay } = await import('../src/planner/ruleEngine.ts')
  const base = { description: { zh: null, en: null }, categories: ['food'], indoor: true, mealOnly: true, sitelinks: 0, whs: false, website: null, address: null, wikipedia: { zh: null, en: null }, sourceUrl: '', image: null, visitMin: 60, distanceFromCentreKm: 0 }
  const sight = { ...base, id: 'Q1', name: { zh: null, en: 'Museum' }, latlng: [5.41, 100.33], categories: ['museums'], typeIds: ['Q33506'], mealOnly: false, visitMin: 120 }
  const closed = { ...base, id: 'geo:closed', name: { zh: null, en: 'Closed Tue' }, latlng: [5.4101, 100.3301], typeIds: ['osm:restaurant'], openingHours: 'We-Mo 11:00-22:00' }
  const open = { ...base, id: 'geo:open', name: { zh: null, en: 'Open daily' }, latlng: [5.412, 100.332], typeIds: ['osm:restaurant'], openingHours: 'Mo-Su 10:00-22:00' }
  const r = scheduleDay([sight, { ...sight, id: 'Q2', latlng: [5.413, 100.333] }] as never, 'moderate', [closed, open] as never, new Set(), true, '2026-12-08')
  const meals = r.items.filter((i) => i.kind === 'meal') as Array<{ suggestionId: string | null }>
  assert.ok(meals.length > 0)
  assert.ok(meals.every((m) => m.suggestionId !== 'geo:closed'))
  assert.ok(meals.some((m) => m.suggestionId === 'geo:open'))
})
