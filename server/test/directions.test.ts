import { test } from 'node:test'
import assert from 'node:assert/strict'
import { legDirections, timetableMoment } from '../src/services/directions.ts'
import { dayDirections } from '../src/services/dayDirections.ts'
import type { ProviderFetcher } from '../src/providers/fetcher.ts'
import type { Activity, TripDetail } from '../src/repos/trips.ts'

// Owner's request (2026-12-16): "we only read the handbook on the trip" — every leg needs the distance,
// the recommended way (walk / public transport / taxi) and, for public transport, lines and stops.

type Route = (url: string) => unknown
const fetcherOf = (route: Route, calls: string[] = []) =>
  ({
    fetchJson: async (_p: string, { url }: { url: string }) => {
      calls.push(url)
      const data = route(url)
      if (data instanceof Error) throw data
      return { data }
    },
  }) as unknown as ProviderFetcher

const walkOnly = (sec: number, m: number) => ({ direct: [{ duration: sec, legs: [{ mode: 'WALK', distance: m, duration: sec }] }], itineraries: [] })

// Tokyo Skytree → Akihabara, as Transitous answered on 2026-12-17 (trimmed).
const skytreeToAkihabara = {
  direct: [{ duration: 3634, legs: [{ mode: 'WALK', distance: 4356, duration: 3634 }] }],
  itineraries: [
    {
      duration: 1200,
      transfers: 1,
      legs: [
        { mode: 'WALK', distance: 473, duration: 420, from: { name: 'START' }, to: { name: '押上〈スカイツリー前〉 Oshiage (Skytree)' } },
        {
          mode: 'SUBWAY',
          duration: 120,
          from: { name: '押上〈スカイツリー前〉 Oshiage (Skytree)' },
          to: { name: '錦糸町 Kinshichō' },
          headsign: '(普通 Local) 中央林間 Chūō-rinkan',
          routeShortName: 'Z',
          routeLongName: '東京メトロ半蔵門線 Tokyo Metro Hanzōmon Line',
          routeColor: '8f76d6',
          intermediateStops: [],
        },
        { mode: 'WALK', distance: 199, duration: 120 },
        {
          mode: 'REGIONAL_RAIL',
          duration: 480,
          from: { name: '錦糸町 Kinshichō' },
          to: { name: '秋葉原 Akihabara' },
          headsign: '(普通 Local) 中野 Nakano',
          routeShortName: 'JB',
          routeLongName: 'JR中央・総武緩行線 JR Chūō-Sobu Local Line',
          routeColor: 'ffdd3a',
          intermediateStops: [{}, {}, {}, {}],
        },
        { mode: 'WALK', distance: 67, duration: 60 },
      ],
    },
    { duration: 1320, transfers: 1, legs: [{ mode: 'WALK', distance: 473, duration: 420 }, { mode: 'REGIONAL_RAIL', duration: 900 }] },
  ],
}

const skytree: [number, number] = [35.7101, 139.8107]
const akihabara: [number, number] = [35.6984, 139.7731]
const opts = { transitousContact: 'owner@example.test', tripDate: '2027-07-20', departAt: '10:00' }

test('the timetable day is the same weekday next week, at the planned local time (fixed for a week, so it can be cached)', () => {
  const now = new Date('2026-12-17T03:00:00Z') // a Thursday
  const t = timetableMoment('2027-07-20', '10:00', 139.8, now) // a Tuesday in Tokyo (UTC+9)
  assert.equal(t.date, '2026-12-22')
  assert.equal(t.iso, '2026-12-22T01:00Z'.replace('Z', ':00Z'))
  assert.equal(timetableMoment('2027-07-20', '10:00', 139.8, new Date('2026-12-20T03:00:00Z')).date, '2026-12-22', 'same answer all week')
})

test('a short walk: walk', async () => {
  const d = await legDirections(fetcherOf(() => walkOnly(624, 701)), [35.7165, 139.7714], [35.7188, 139.7765], opts)
  assert.equal(d.pick, 'walk')
  assert.equal(d.why, 'near')
  assert.deepEqual(d.walk, { meters: 701, min: 10 })
  assert.equal(d.transitStatus, 'none')
})

test('public transport when it is much quicker: every step, line, direction, stops and changes', async () => {
  const d = await legDirections(fetcherOf(() => skytreeToAkihabara), skytree, akihabara, opts)
  assert.equal(d.pick, 'transit')
  assert.equal(d.why, 'faster')
  assert.equal(d.walk?.min, 61)
  assert.equal(d.transit?.min, 20)
  assert.equal(d.transit?.transfers, 1)
  const [w1, r1, w2, r2, w3] = d.transit!.steps
  assert.deepEqual(w1, { kind: 'walk', meters: 473, min: 7 })
  assert.equal(r1?.kind, 'ride')
  if (r1?.kind === 'ride') {
    assert.equal(r1.mode, 'subway')
    assert.equal(r1.line, '東京メトロ半蔵門線 Tokyo Metro Hanzōmon Line')
    assert.equal(r1.code, 'Z')
    assert.equal(r1.color, '#8f76d6')
    assert.equal(r1.from, '押上〈スカイツリー前〉 Oshiage (Skytree)')
    assert.equal(r1.to, '錦糸町 Kinshichō')
    assert.equal(r1.stops, 1)
  }
  assert.deepEqual(w2, { kind: 'walk', meters: 199, min: 2 })
  if (r2?.kind === 'ride') assert.equal(r2.stops, 5)
  assert.deepEqual(w3, { kind: 'walk', meters: 67, min: 1 })
  assert.ok(d.km > 3 && d.km < 4)
  assert.equal(d.timetableDate !== null, true)
})

test('about as quick on foot (within 5 min) and under 30 min: walk', async () => {
  const plan = { ...walkOnly(1500, 1900), itineraries: [{ duration: 1260, transfers: 0, legs: [{ mode: 'WALK', distance: 300, duration: 300 }, { mode: 'BUS', duration: 900, routeShortName: '7' }] }] }
  const d = await legDirections(fetcherOf(() => plan), skytree, akihabara, opts)
  assert.equal(d.pick, 'walk')
  assert.equal(d.why, 'similar')
})

test('no public transport and too far to walk: taxi, with the road time', async () => {
  const d = await legDirections(
    fetcherOf((url) => (url.includes('transitous') ? { direct: [], itineraries: [] } : { features: [{ properties: { distance: 12_400, time: 1320 } }] })),
    skytree,
    [35.62, 139.75],
    opts,
  )
  assert.equal(d.pick, 'taxi')
  assert.equal(d.why, 'far')
  assert.deepEqual(d.drive, { km: 12.4, min: 22 })
})

test('when public transport cannot be looked up, walking is estimated and said to be', async () => {
  const d = await legDirections(fetcherOf(() => new Error('down')), [35.7165, 139.7714], [35.7188, 139.7765], opts)
  assert.equal(d.transitStatus, 'error')
  assert.equal(d.walk?.estimated, true)
  assert.equal(d.pick, 'walk')
  const off = await legDirections(fetcherOf(() => ({ features: [] })), skytree, [35.62, 139.75], { ...opts, transitousContact: undefined })
  assert.equal(off.transitStatus, 'off')
  assert.equal(off.pick, 'taxi')
  assert.equal(off.why, 'no_lookup', 'not "no public transport": it was not looked up')
})

const act = (id: string, over: Partial<Activity>): Activity => ({
  id,
  dayId: 'd',
  position: 0,
  startTime: null,
  title: id,
  placeId: null,
  placeName: id,
  address: null,
  description: '',
  imageUrl: null,
  imageAttribution: null,
  latlng: null,
  durationMin: 60,
  durationProvenance: 'estimated',
  transportMode: null,
  cost: null,
  costCurrency: null,
  costProvenance: 'unavailable',
  notes: '',
  sourceProvider: null,
  sourceUrl: null,
  externalId: null,
  createdAt: '',
  updatedAt: '',
  ...over,
})

const trip = (days: Activity[][]): TripDetail =>
  ({
    id: 't',
    days: days.map((activities, i) => ({ id: `d${i}`, tripId: 't', dayIndex: i, date: `2027-07-${17 + i}`, notes: '', activities })),
  }) as unknown as TripDetail

test('a day: legs between its places in order, from last night’s stay and back to tonight’s', async () => {
  const hotel = act('hotel', { title: '住宿：Hotel A', placeName: 'Hotel A', latlng: [35.69, 139.7] })
  const t = trip([
    [hotel],
    [
      act('A', { latlng: skytree, startTime: '09:00' }),
      act('lunch', { title: '午餐 · X', placeName: 'X', latlng: [35.705, 139.8], startTime: '12:00' }),
      act('B', { latlng: akihabara, startTime: '13:30' }),
    ],
  ])
  const calls: string[] = []
  const r = await dayDirections(fetcherOf(() => skytreeToAkihabara, calls), t, 'd1', 'owner@example.test')
  assert.equal(r.hasStay, true)
  assert.deepEqual(
    r.legs.map((l) => [l.fromId, l.toId]),
    [
      [null, 'A'],
      ['A', 'lunch'],
      ['lunch', 'B'],
      ['B', null],
    ],
  )
  assert.equal(r.legs[0]!.fromName, 'Hotel A')
  assert.ok(calls[0]!.includes('time=2'), 'asks for a timetable moment')
})

test('a flight in the middle of the day ends the chain: no leg across cities, no stay leg before it', async () => {
  const hotel = act('hotel', { title: '住宿：Hotel A', placeName: 'Hotel A', latlng: [35.69, 139.7] })
  const t = trip([
    [hotel],
    [act('fly', { title: '前往首尔', transportMode: 'flight' }), act('S1', { latlng: [37.57, 126.98] }), act('S2', { latlng: [37.58, 126.99] })],
  ])
  const r = await dayDirections(fetcherOf(() => walkOnly(600, 800)), t, 'd1', 'owner@example.test')
  assert.deepEqual(
    r.legs.map((l) => [l.fromId, l.toId]),
    [['S1', 'S2']],
  )
})

test('without any stay, only the legs between places', async () => {
  const t = trip([[act('A', { latlng: skytree }), act('B', { latlng: akihabara })]])
  const r = await dayDirections(fetcherOf(() => skytreeToAkihabara), t, 'd0', 'owner@example.test')
  assert.equal(r.hasStay, false)
  assert.equal(r.legs.length, 1)
})

test('a metro line filed as "rail" in the timetable is shown as metro', async () => {
  const plan = {
    direct: [{ duration: 3000, legs: [{ mode: 'WALK', distance: 3800, duration: 3000 }] }],
    itineraries: [{ duration: 900, transfers: 0, legs: [{ mode: 'WALK', distance: 300, duration: 240 }, { mode: 'RAIL', duration: 480, routeShortName: 'H', routeLongName: '東京メトロ日比谷線 Tokyo Metro Hibiya Line' }, { mode: 'WALK', distance: 200, duration: 180 }] }],
  }
  const d = await legDirections(fetcherOf(() => plan), skytree, akihabara, opts)
  const ride = d.transit!.steps.find((s) => s.kind === 'ride')
  assert.equal(ride?.kind === 'ride' && ride.mode, 'subway')
})

test("Seoul city buses (filed as trams in Korea's KTDB feed) are shown as buses; an empty line name '-' is ignored", async () => {
  const plan = {
    direct: [{ duration: 2400, legs: [{ mode: 'WALK', distance: 2900, duration: 2400 }] }],
    itineraries: [{ duration: 1200, transfers: 0, legs: [{ mode: 'WALK', distance: 200, duration: 180 }, { mode: 'TRAM', duration: 840, routeShortName: '151', routeLongName: '-', agencyName: 'KTDB', from: { name: '남대문시장앞.이회영활동터' }, to: { name: '창덕궁.우리소리박물관' } }, { mode: 'WALK', distance: 100, duration: 120 }] }],
  }
  const d = await legDirections(fetcherOf(() => plan), [37.5598, 126.977], [37.5794, 126.991], opts)
  const ride = d.transit!.steps.find((s) => s.kind === 'ride')
  assert.ok(ride?.kind === 'ride')
  if (ride?.kind === 'ride') {
    assert.equal(ride.mode, 'bus')
    assert.equal(ride.line, '151')
    assert.equal(ride.code, null)
  }
})
