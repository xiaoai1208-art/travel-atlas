/**
 * Minimal image inspection without native dependencies: format from the file's magic bytes,
 * pixel size from the header, and (for JPEG) the EXIF "date taken". Anything unrecognised is rejected,
 * so only real images are stored no matter what the browser claims the type is.
 */
export type ImageInfo = { mime: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'; ext: string; width: number | null; height: number | null; takenAt: string | null }

export function inspectImage(buf: Buffer): ImageInfo | null {
  if (buf.length < 16) return null
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let width: number | null = null
    let height: number | null = null
    let takenAt: string | null = null
    let i = 2
    while (i + 4 < buf.length) {
      if (buf[i] !== 0xff) break
      const marker = buf[i + 1]
      const len = buf.readUInt16BE(i + 2)
      if (marker === 0xe1 && buf.toString('latin1', i + 4, i + 10) === 'Exif\0\0') takenAt = exifDate(buf.subarray(i + 10, i + 2 + len))
      // SOF0..SOF15 except DHT(C4), JPG(C8), DAC(CC)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        height = buf.readUInt16BE(i + 5)
        width = buf.readUInt16BE(i + 7)
        break
      }
      if (marker === 0xda) break
      i += 2 + len
    }
    return { mime: 'image/jpeg', ext: 'jpg', width, height, takenAt }
  }
  // PNG
  if (buf.toString('latin1', 1, 4) === 'PNG') return { mime: 'image/png', ext: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), takenAt: null }
  // GIF
  if (buf.toString('latin1', 0, 4) === 'GIF8') return { mime: 'image/gif', ext: 'gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8), takenAt: null }
  // WebP
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = buf.toString('latin1', 12, 16)
    let width: number | null = null
    let height: number | null = null
    if (chunk === 'VP8X' && buf.length >= 30) {
      width = 1 + buf.readUIntLE(24, 3)
      height = 1 + buf.readUIntLE(27, 3)
    } else if (chunk === 'VP8 ' && buf.length >= 30) {
      width = buf.readUInt16LE(26) & 0x3fff
      height = buf.readUInt16LE(28) & 0x3fff
    } else if (chunk === 'VP8L' && buf.length >= 25) {
      const b = buf.readUInt32LE(21)
      width = (b & 0x3fff) + 1
      height = ((b >> 14) & 0x3fff) + 1
    }
    return { mime: 'image/webp', ext: 'webp', width, height, takenAt: null }
  }
  return null
}

/** DateTimeOriginal (0x9003) from a TIFF/EXIF block, as an ISO date-time without zone. */
function exifDate(tiff: Buffer): string | null {
  try {
    const le = tiff.toString('latin1', 0, 2) === 'II'
    const u16 = (o: number) => (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o))
    const u32 = (o: number) => (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o))
    const readIfd = (off: number) => {
      const n = u16(off)
      const tags = new Map<number, number>()
      for (let k = 0; k < n; k++) {
        const e = off + 2 + k * 12
        tags.set(u16(e), e)
      }
      return tags
    }
    const ifd0 = readIfd(u32(4))
    const exifPtr = ifd0.get(0x8769)
    const lookIn = exifPtr !== undefined ? readIfd(u32(exifPtr + 8)) : ifd0
    const entry = lookIn.get(0x9003) ?? lookIn.get(0x9004) ?? ifd0.get(0x0132)
    if (entry === undefined) return null
    const s = tiff.toString('latin1', u32(entry + 8), u32(entry + 8) + 19)
    const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(s)
    if (!m || m[1] === '0000') return null
    return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`
  } catch {
    return null
  }
}
