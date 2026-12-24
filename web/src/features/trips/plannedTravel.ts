export type PlannedTravel = { mode: 'walk' | 'transit' | 'drive'; min: number }

/** The planner's line "从上一站坐地铁 / 公交约 24 分钟…" (or its English) in an activity's app text. */
export function plannedTravel(text: string | null | undefined): PlannedTravel | null {
  for (const line of (text ?? '').split('\n')) {
    const zh = /^从上一站(步行|打车 \/ 开车|坐地铁 \/ 公交)约 (\d+) 分钟/.exec(line.trim())
    const en = /^About (\d+) min (on foot|by taxi \/ car|by metro \/ bus) from the previous stop/.exec(line.trim())
    if (!zh && !en) continue
    const word = zh ? zh[1]! : en![2]!
    const mode = word === '步行' || word === 'on foot' ? 'walk' : word === '坐地铁 / 公交' || word === 'by metro / bus' ? 'transit' : 'drive'
    return { mode, min: Number(zh ? zh[2] : en![1]) }
  }
  return null
}
