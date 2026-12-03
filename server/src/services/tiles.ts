import fs from 'node:fs'
import path from 'node:path'
import type { ProviderFetcher } from '../providers/fetcher.js'

const inflight = new Map<string, Promise<Buffer>>()

/**
 * One map tile (Geoapify "positron" style — quiet and light, so routes and pins stand out),
 * fetched once and then served from disk. The API key never reaches the browser.
 */
export async function mapTile(fetcher: ProviderFetcher, cacheDir: string, z: number, x: number, y: number, retina: boolean): Promise<Buffer> {
  const name = `${z}/${x}/${y}${retina ? '@2x' : ''}.png`
  const file = path.join(cacheDir, name)
  if (fs.existsSync(file)) return fs.readFileSync(file)
  const pending = inflight.get(name)
  if (pending) return pending
  const p = (async () => {
    const url = `https://maps.geoapify.com/v1/tile/positron/${z}/${x}/${y}${retina ? '@2x' : ''}.png`
    const img = await fetcher.fetchBinary('geoapify_tiles', { url, auth: { type: 'query', param: 'apiKey' } })
    if (!img.contentType.startsWith('image/')) throw new Error('Tile service did not return an image')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, img.bytes)
    return img.bytes
  })()
  inflight.set(name, p)
  try {
    return await p
  } finally {
    inflight.delete(name)
  }
}
