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
 * start time. Times carry the destination's time zone (TZID, e.g. Asia/Ho_Chi_Minh) when it is known,
 * so a phone left on home time still shows them right; otherwise they are "floating" local times.
 * Activities without a duration get one hour, marked as an assumption in the description.
 */
export function tripToIcs(trip: TripDetail, text: { assumedHour: string; source: string }, zoneOfDay: (dayIndex: number) => string | null = () => null): string {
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
      const desc = [a.description, a.info, a.notes, a.durationMin ? '' : text.assumedHour, a.sourceUrl ? `${text.source}: ${a.sourceUrl}` : ''].filter(Boolean).join('\n')
      lines.push(
        'BEGIN:VEVENT',
        `UID:${a.id}@travel-atlas`,
        `DTSTAMP:${stamp}`,
        zone ? `DTSTART;TZID=${zone}:${fmt(start)}` : `DTSTART:${fmt(start)}`,
        zone ? `DTEND;TZID=${zone}:${fmt(end)}` : `DTEND:${fmt(end)}`,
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
