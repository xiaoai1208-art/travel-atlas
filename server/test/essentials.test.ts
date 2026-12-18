import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countryEssentials, currentClaims, summariseMonths } from '../src/services/essentials.ts'
import type { ProviderFetcher } from '../src/providers/fetcher.ts'

const item = (id: string) => ({ datavalue: { value: { id } } })
const qty = (amount: string) => ({ datavalue: { value: { amount } } })

test('current claims: preferred wins, ended and deprecated statements are history', () => {
  const left = { rank: 'normal' as const, mainsnak: item('Q11920728'), qualifiers: { P582: [{}] } }
  const right = { rank: 'preferred' as const, mainsnak: item('Q14565199') }
  assert.deepEqual(currentClaims([left, right]), [right])
  const a = { rank: 'normal' as const, mainsnak: item('Q1') }
  const b = { rank: 'deprecated' as const, mainsnak: item('Q2') }
  assert.deepEqual(currentClaims([a, b]), [a])
  assert.deepEqual(currentClaims(undefined), [])
})

test('essentials read numbers, plug letters, voltage and driving side from Wikidata', async () => {
  const fetcher = {
    async fetchJson(_id: string, { url }: { url: string }) {
      if (url.includes('props=claims')) {
        return {
          data: {
            entities: {
              Q17: {
                claims: {
                  P2852: [
                    { rank: 'normal', mainsnak: item('Q25648823'), qualifiers: { P366: [item('Q35535')] } },
                    { rank: 'normal', mainsnak: item('Q2807090'), qualifiers: { P366: [item('Q6498663')] } },
                  ],
                  P2853: [{ rank: 'normal', mainsnak: item('Q24288456') }, { rank: 'normal', mainsnak: item('Q24288454') }],
                  P2884: [
                    { rank: 'normal', mainsnak: qty('+100'), qualifiers: { P2144: [qty('+50')] } },
                    { rank: 'normal', mainsnak: qty('+100'), qualifiers: { P2144: [qty('+60')] } },
                  ],
                  P1622: [{ rank: 'normal', mainsnak: item('Q11920728') }],
                  P474: [{ rank: 'normal', mainsnak: { datavalue: { value: '+81' } } }],
                },
              },
            },
          },
        }
      }
      if (url.includes('props=labels%7Caliases')) {
        return {
          data: {
            entities: {
              Q24288454: { labels: { en: { value: 'NEMA 1-15' } }, aliases: { en: [{ value: 'Type A' }] } },
              Q24288456: { labels: { en: { value: 'NEMA 5-15' } }, aliases: { en: [{ value: 'Type B' }] } },
            },
          },
        }
      }
      const labels: Record<string, string> = { Q25648823: '110', Q2807090: '119', Q35535: 'police', Q6498663: 'fire', Q24288454: 'NEMA 1-15', Q24288456: 'NEMA 5-15' }
      const ids = /ids=([^&]+)/.exec(url)![1]!.split('%7C')
      return { data: { entities: Object.fromEntries(ids.map((i) => [i, { labels: labels[i] ? { en: { value: labels[i] } } : {} }])) } }
    },
  } as unknown as ProviderFetcher
  const e = await countryEssentials(fetcher, 'Q17')
  // Wikidata lists 119 only as fire; JNTO's "Fire/Ambulance 119" adds the ambulance, with its source.
  assert.deepEqual(e.emergency.map((x) => [x.number, x.uses.map((u) => u.en)]), [['110', ['police']], ['119', ['fire', 'ambulance']]])
  assert.equal(e.emergency[1]!.addedFrom?.url, 'https://www.japan.travel/en/plan/hotline/')
  assert.equal(e.emergency[0]!.addedFrom, undefined)
  assert.deepEqual(e.plugs.map((p) => p.type), ['A', 'B'])
  assert.deepEqual(e.voltage, [{ volts: 100, hertz: 50 }, { volts: 100, hertz: 60 }])
  assert.equal(e.drivingSide, 'left')
  assert.equal(e.callingCode, '+81')
})

test('monthly climate averages each month and counts rainy days per year', () => {
  const time: string[] = []
  const max: number[] = []
  const min: number[] = []
  const precip: number[] = []
  const dl: number[] = []
  for (const y of [2023, 2024]) {
    for (let m = 1; m <= 12; m++) {
      for (let d = 1; d <= 10; d++) {
        time.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
        max.push(m)
        min.push(m - 5)
        precip.push(d <= 3 ? 2 : 0)
        dl.push(3600 * 8)
      }
    }
  }
  const months = summariseMonths(
    { time, temperature_2m_max: max, temperature_2m_min: min, precipitation_sum: precip, daylight_duration: dl },
    2,
  )
  assert.equal(months.length, 12)
  assert.deepEqual(months[0], { month: 1, maxC: 1, minC: -4, wetDays: 3, precipMm: 6, daylightH: 8 })
  assert.equal(months[11]!.maxC, 12)
})
