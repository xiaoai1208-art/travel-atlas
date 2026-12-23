import type { Essentials, MonthClimate } from './queries'

export type TipKind = 'freezing' | 'cold' | 'cool' | 'warm' | 'hot' | 'rainy' | 'dark' | 'bright' | 'drive' | 'plug'

/** A packing / planning tip and the measured number it rests on. */
export type Tip = { kind: TipKind; vars: Record<string, string | number> }

/**
 * Tips that follow directly from the measured climate of the chosen months and from Wikidata's
 * facts. Nothing is added that the numbers do not show; with several months the extremes count.
 */
export function guideTips(months: MonthClimate[], essentials: Essentials | null | undefined): Tip[] {
  const tips: Tip[] = []
  if (months.length) {
    const minC = Math.min(...months.map((m) => m.minC))
    const maxC = Math.max(...months.map((m) => m.maxC))
    const wet = Math.max(...months.map((m) => m.wetDays))
    const light = months.map((m) => m.daylightH).filter((x): x is number => x !== null)
    if (minC <= 0) tips.push({ kind: 'freezing', vars: { c: Math.round(minC) } })
    else if (minC <= 10) tips.push({ kind: 'cold', vars: { c: Math.round(minC) } })
    else if (minC <= 18) tips.push({ kind: 'cool', vars: { c: Math.round(minC) } })
    if (maxC >= 32) tips.push({ kind: 'hot', vars: { c: Math.round(maxC) } })
    else if (maxC >= 27) tips.push({ kind: 'warm', vars: { c: Math.round(maxC) } })
    if (wet >= 12) tips.push({ kind: 'rainy', vars: { n: wet } })
    if (light.length && Math.min(...light) < 8) tips.push({ kind: 'dark', vars: { h: Math.min(...light).toFixed(1) } })
    if (light.length && Math.max(...light) > 17) tips.push({ kind: 'bright', vars: { h: Math.max(...light).toFixed(1) } })
  }
  if (essentials?.plugs.length) {
    const types = essentials.plugs.map((p) => p.type).filter(Boolean).join(' / ')
    const volts = [...new Set(essentials.voltage.map((v) => v.volts))].join(' / ')
    if (types) tips.push({ kind: 'plug', vars: { types, volts: volts || '?' } })
  }
  if (essentials?.drivingSide) tips.push({ kind: 'drive', vars: { side: essentials.drivingSide } })
  return tips
}

/** Months a trip touches, in order (Dec → Jan wraps). */
export function tripMonths(start: string, end: string): number[] {
  const out: number[] = []
  let y = Number(start.slice(0, 4))
  let m = Number(start.slice(5, 7))
  const ey = Number(end.slice(0, 4))
  const em = Number(end.slice(5, 7))
  while ((y < ey || (y === ey && m <= em)) && out.length < 12) {
    out.push(m)
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}
