/** Minutes the zone is ahead of UTC at `at` (handles daylight saving). */
export function zoneOffsetMin(timeZone: string, at = new Date()): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at)
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
    return Math.round((asUtc - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000)
  } catch {
    return null
  }
}
