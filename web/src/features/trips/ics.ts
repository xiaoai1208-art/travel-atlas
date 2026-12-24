import { zoneOffsetMin } from '../../lib/timezone'
import type { TripDetail } from './types'

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const compact = (d: string) => d.replace(/-/g, '')
const nextDay = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + 1)
  return x.toISOString().slice(0, 10)
}

/** Lines longer than 75 octets are folded, as RFC 5545 asks. */
function fold(line: string): string {
  const out: string[] = []
  let cur = ''
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > 74) {
      out.push(cur)
      cur = ' ' + ch
    } else cur += ch
  }
  out.push(cur)
  return out.join('\r\n')
}

/**
 * The trip as an .ics calendar: one all-day event for the trip and one event per activity that has a
 * start time. When the destination's time zone is known, times are written in UTC (…Z), worked out from
 * that zone for that date: every calendar app reads them right, with no time-zone definition (VTIMEZONE)
 * needed. Without a zone they are "floating" local times.
 * Activities without a duration get one hour, marked as an assumption in the description.
 */
export function tripToIcs(trip: TripDetail, text: { assumedHour: string; source: string; hours?: (raw: string) => string }, zoneOfDay: (dayIndex: number) => string | null = () => null): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Travel Atlas//Trip export//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(trip.name)}`]
  lines.push(
    'BEGIN:VEVENT',
    `UID:trip-${trip.id}@travel-atlas`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(trip.startDate)}`,
    `DTEND;VALUE=DATE:${compact(nextDay(trip.endDate))}`,
    `SUMMARY:${esc(trip.name)}`,
    `LOCATION:${esc(trip.destinationName)}`,
    'END:VEVENT',
  )
  for (const day of trip.days) {
    for (const a of day.activities) {
      if (!a.startTime) continue
      const [h, m] = a.startTime.split(':').map(Number)
      const dur = a.durationMin ?? 60
      const [y, mo, dd] = day.date.split('-').map(Number)
      const start = new Date(Date.UTC(y, mo - 1, dd, h, m)) // UTC used only as a calendar; written without "Z" (floating time)
      const end = new Date(start.getTime() + dur * 60_000)
      const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').slice(0, 15)
      const zone = zoneOfDay(day.dayIndex)
      // Local time in the zone → UTC (checked again at the result, for the day clocks change).
      let utcStart: Date | null = null
      if (zone) {
        const off1 = zoneOffsetMin(zone, new Date(start.getTime()))
        const off2 = off1 === null ? null : zoneOffsetMin(zone, new Date(start.getTime() - off1 * 60_000))
        if (off2 !== null) utcStart = new Date(start.getTime() - off2 * 60_000)
      }
      const utcEnd = utcStart ? new Date(utcStart.getTime() + dur * 60_000) : null
      const fmtZ = (d: Date) => `${fmt(d)}Z`
      // OpenStreetMap's "Mo-Su 11:00-23:00" written for people.
      const info = text.hours ? (a.info ?? '').replace(/((?:Mo|Tu|We|Th|Fr|Sa|Su|PH)[^。.；;\n]*\d{1,2}:\d{2}[^。；;\n]*?)(?=[。.；;]\s|[。；;]|$)/g, (m) => text.hours!(m.trim())) : a.info
      const desc = [a.description, info, a.notes, a.durationMin ? '' : text.assumedHour, a.sourceUrl ? `${text.source}: ${a.sourceUrl}` : ''].filter(Boolean).join('\n')
      lines.push(
        'BEGIN:VEVENT',
        `UID:${a.id}@travel-atlas`,
        `DTSTAMP:${stamp}`,
        utcStart ? `DTSTART:${fmtZ(utcStart)}` : `DTSTART:${fmt(start)}`,
        utcEnd ? `DTEND:${fmtZ(utcEnd)}` : `DTEND:${fmt(end)}`,
        `SUMMARY:${esc(a.title)}`,
        ...(a.placeName || a.address ? [`LOCATION:${esc([a.placeName, a.address].filter(Boolean).join(', '))}`] : []),
        ...(a.latlng ? [`GEO:${a.latlng[0].toFixed(6)};${a.latlng[1].toFixed(6)}`] : []),
        ...(desc ? [`DESCRIPTION:${esc(desc)}`] : []),
        'END:VEVENT',
      )
    }
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

export function downloadText(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
