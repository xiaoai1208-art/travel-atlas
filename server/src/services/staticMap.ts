import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { ProviderFetcher } from '../providers/fetcher.js'

export type MapStop = { latlng: [number, number]; label: string }

const SAGE = '%237a9c84'
const FOREST = '%23395b46'

/**
 * A light, quiet map image (Geoapify Static Maps, style "positron") with numbered stops and a dashed
 * line showing their order — not the travelled route. ~10–20 credits per map, so every image is kept
 * on disk and printed again for free.
 */
export async function staticMap(fetcher: ProviderFetcher, cacheDir: string, stops: MapStop[], size: { w: number; h: number }): Promise<{ bytes: Buffer; contentType: string }> {
  const pts = stops.slice(0, 30)
  const markers = pts
    .map((s) => `lonlat:${s.latlng[1].toFixed(5)},${s.latlng[0].toFixed(5)};type:material;color:${SAGE};size:42;text:${encodeURIComponent(s.label.slice(0, 3))};contentcolor:%23ffffff;contentsize:13;whitecircle:no`)
    .join('|')
  const line = pts.length > 1 ? `&geometry=polyline:${pts.map((s) => `${s.latlng[1].toFixed(5)},${s.latlng[0].toFixed(5)}`).join(',')};linecolor:${FOREST};linewidth:3;lineopacity:0.7;linestyle:dashed` : ''
  const view = pts.length === 1 ? `&center=lonlat:${pts[0].latlng[1].toFixed(5)},${pts[0].latlng[0].toFixed(5)}&zoom=14` : ''
  const url = `https://maps.geoapify.com/v1/staticmap?style=positron&width=${size.w}&height=${size.h}&scaleFactor=2&format=jpeg${view}&marker=${markers}${line}`
  const file = path.join(cacheDir, `${crypto.createHash('sha1').update(url).digest('hex')}.jpg`)
  if (fs.existsSync(file)) return { bytes: fs.readFileSync(file), contentType: 'image/jpeg' }
  const img = await fetcher.fetchBinary('geoapify', { url, auth: { type: 'query', param: 'apiKey' } })
  if (!img.contentType.startsWith('image/')) throw new Error('Map service did not return an image')
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.writeFileSync(file, img.bytes)
  return img
}
