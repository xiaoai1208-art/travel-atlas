/**
 * Sunrise and sunset from the NOAA solar position equations (accurate to a few minutes,
 * which is enough to keep outdoor sights in daylight). No network call.
 */
export type SunTimes =
  | { kind: 'normal'; sunriseUtcMin: number; sunsetUtcMin: number }
  | { kind: 'polar_night' }
  | { kind: 'midnight_sun' }

const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

export function sunTimesUtc(date: string, lat: number, lng: number): SunTimes {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const start = Date.UTC(y, 0, 1)
  const dayOfYear = Math.floor((Date.UTC(y, m - 1, d) - start) / 86_400_000) + 1
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const gamma = ((2 * Math.PI) / (leap ? 366 : 365)) * (dayOfYear - 1)
  const eqTime =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma))
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma)
  // 90.833° = refraction and the sun's radius (official sunrise / sunset).
  const cosH = Math.cos(rad(90.833)) / (Math.cos(rad(lat)) * Math.cos(decl)) - Math.tan(rad(lat)) * Math.tan(decl)
  if (cosH > 1) return { kind: 'polar_night' }
  if (cosH < -1) return { kind: 'midnight_sun' }
  const ha = deg(Math.acos(cosH))
  const noon = 720 - 4 * lng - eqTime
  return { kind: 'normal', sunriseUtcMin: noon - 4 * ha, sunsetUtcMin: noon + 4 * ha }
}

/** Local sunrise / sunset in minutes after midnight, given the place's UTC offset. null when unknown. */
export function localSun(date: string, latlng: [number, number], utcOffsetSec: number | null | undefined): { rise: number; set: number } | 'polar_night' | 'midnight_sun' | null {
  if (utcOffsetSec === null || utcOffsetSec === undefined) return null
  const s = sunTimesUtc(date, latlng[0], latlng[1])
  if (s.kind !== 'normal') return s.kind
  const off = utcOffsetSec / 60
  return { rise: Math.round(s.sunriseUtcMin + off), set: Math.round(s.sunsetUtcMin + off) }
}
