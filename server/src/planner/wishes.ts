import { isUnsafe } from './categories.js'
import type { Candidate, PlanDay, VisitItem } from './types.js'

/**
 * A must-do the traveller named ("看红毛猩猩", "跳岛", "elephant camp") and the kind of real place that
 * does it. Only wishes with a known kind of place are matched; anything else is left to the assistant's
 * picks and the "book locally" slots.
 */
/** best: a name made for it (an orangutan centre); place: a name of the kind (a zoo); types: Wikidata types of the kind. */
type WishRule = { wish: RegExp; place: RegExp; best?: RegExp; types?: string[]; search?: string }

const RULES: WishRule[] = [
  { wish: /猩猩|orang.?utan|orangutan/i, place: /orang.?utan|猩猩|wildlife|sanctuary|rehabilitat|zoo|野生动物|动物园|保护区/i, best: /orang.?utan|猩猩|wildlife|sanctuary|rehabilitat|野生动物|保护区/i, types: ['Q43501', 'Q179049'], search: 'orangutan' },
  { wish: /大象|象营|elephant|gajah/i, place: /elephant|大象|象|gajah|chang/i, search: 'elephant' },
  { wish: /熊猫|panda/i, place: /panda|熊猫/i, search: 'panda' },
  { wish: /考拉|袋鼠|koala|kangaroo/i, place: /koala|kangaroo|wildlife|sanctuary|考拉|袋鼠|zoo|动物园/i, types: ['Q43501'], search: 'koala' },
  { wish: /野生动物|动物园|看动物|wildlife|zoo|safari/i, place: /wildlife|zoo|safari|sanctuary|动物园|野生动物/i, types: ['Q43501'], search: 'wildlife' },
  { wish: /跳岛|出海|岛屿|海岛|上岛|island.?hop|islands?\b|pulau/i, place: /island|pulau|marine park|岛|海洋公园|海上公园|ko\s|tunku abdul rahman/i, best: /marine park|island|pulau|海洋公园|群岛|tunku abdul rahman/i, types: ['Q23442', 'Q33837'], search: 'island' },
  { wish: /海滩|沙滩|beach|pantai/i, place: /beach|pantai|海滩|沙滩|haad|hat\s/i, types: ['Q40080'], search: 'beach' },
  { wish: /浮潜|潜水|snorkel|diving|dive/i, place: /marine park|reef|island|pulau|海洋公园|礁|岛/i, search: 'marine park' },
  { wish: /洞|cave|gua\b/i, place: /cave|gua\b|洞|岩/i, types: ['Q35509'], search: 'cave' },
  { wish: /瀑布|waterfall|air terjun/i, place: /waterfall|falls|瀑布|air terjun/i, types: ['Q34038'], search: 'waterfall' },
  { wish: /雨林|rainforest|jungle|热带森林/i, place: /rainforest|jungle|forest|雨林|森林|national park|国家公园/i, types: ['Q46169', 'Q179049'] },
  { wish: /水族馆|海洋馆|aquarium/i, place: /aquarium|水族馆|海洋馆|美ら海/i, types: ['Q2281788'], search: 'aquarium' },
  { wish: /乐高|legoland/i, place: /legoland|乐高|樂高/i, search: 'Legoland' },
  { wish: /环球影城|universal studios/i, place: /universal studios|环球影城|環球影城/i, search: 'Universal Studios' },
  { wish: /迪士尼|disney/i, place: /disney|迪士尼|迪士尼/i, search: 'Disney' },
  { wish: /长城|great wall/i, place: /长城|great wall/i, best: /慕田峪|八达岭|居庸关|司马台|金山岭|mutianyu|badaling|juyongguan|simatai|jinshanling/i, search: 'Mutianyu' },
  { wish: /太平山|victoria peak|the peak\b/i, place: /太平山|victoria peak|山顶缆车|peak tram|凌霄阁|sky terrace/i, search: 'Victoria Peak' },
  { wish: /花园|植物园|garden/i, place: /garden|花园|植物园|gardens by the bay|滨海湾/i, types: ['Q167346', 'Q1107656'], search: 'garden' },
  { wish: /葡萄酒|酒庄|品酒|wine|winery/i, place: /winery|wine|酒庄|葡萄酒|vineyard|marani/i, types: ['Q156362', 'Q22746'], search: 'winery' },
  { wish: /滑雪|ski/i, place: /ski|滑雪|スキー/i, types: ['Q130003'], search: 'ski resort' },
  { wish: /爬山|徒步|登山|远足|hiking|trek/i, place: /trail|hiking|national park|nature reserve|国家公园|步道|峡谷|canyon|gorge/i, types: ['Q46169', 'Q179049', 'Q2143825', 'Q150784'], search: 'national park' },
  { wish: /萤火虫|firefl/i, place: /firefl|萤火虫|kelip/i, search: 'firefly' },
  { wish: /温泉|onsen|hot spring/i, place: /onsen|hot spring|温泉/i, search: 'hot spring' },
  { wish: /寺|庙|temple|wat\b/i, place: /temple|wat\b|寺|庙|shrine|神社/i },
  { wish: /夜市|night market/i, place: /night market|夜市|pasar malam/i },
  { wish: /博物馆|museum/i, place: /museum|博物馆|博物院|美术馆/i },
]

/** Words to search the map data with near each city for the wishes (places the usual sight types miss). */
export function wishSearchWords(wishes: string[]): string[] {
  const kinds = wishes.flatMap((w) => RULES.filter((r) => r.search && r.wish.test(w)).map((r) => r.search!))
  // A sight named in their words (兵马俑, 长城) is searched by that name.
  const named = wishes.filter((w) => !RULES.some((r) => r.wish.test(w))).map((w) => w.replace(/^(想去|想看|要去|去看|看|去|参观|逛|爬|游|visit|see|go to)\s*(the\s+)?/i, '').trim()).filter((w) => w.length >= 2 && w.length <= 20)
  return [...new Set([...named, ...kinds])].slice(0, 6)
}

const label = (c: Candidate) => `${c.name.zh ?? ''} ${c.name.en ?? ''}`

/** The wish is a kind of thing to do (滑雪, 海滩), not a named sight. */
export const isKindWish = (need: string) => RULES.some((r) => r.wish.test(need))

const fold = (x: string) => x.toLowerCase().replace(/[\s'’·・.,()（）-]/g, '')
/** What a wish names, without the verb ("想去长城" → 长城, "visit the Louvre" → louvre). */
const core = (need: string) => fold(need.replace(/^(想去|想看|要去|去看|看|去|参观|逛|爬|游|visit|see|go to)\s*(the\s+)?/i, ''))

/** Candidates named for the wish: 长城 → 八达岭长城, 故宫 → 故宫博物院, Louvre → Musée du Louvre. */
export function namedForWish(need: string, candidates: Candidate[]): Candidate[] {
  const w = core(need)
  if (w.length < 2) return []
  return candidates.filter((c) => !c.mealOnly && (fold(c.wish ?? '') === w || [c.name.zh, c.name.en].some((n) => {
    const x = n ? fold(n) : ''
    return x.length >= 2 && (x.includes(w) || (x.length >= 3 && w.includes(x)))
  })))
}

/**
 * The candidates that do this wish (a place named for it, or of its kind), or null when the wish names no
 * kind of place and no candidate has its name (the app cannot tell either way).
 */
export function placesForWish(need: string, candidates: Candidate[]): Candidate[] | null {
  const rules = RULES.filter((r) => r.wish.test(need))
  const named = namedForWish(need, candidates)
  if (!rules.length) return named.length ? named : null
  const kind = candidates.filter((c) => !c.mealOnly && rules.some((r) => r.place.test(label(c)) || (r.types ?? []).some((t) => c.typeIds.includes(t))))
  return [...new Set([...named, ...kind])]
}

/** How well a place does the wish: named for it (an orangutan centre) beats only being of the type (a zoo). */
function fit(need: string, c: Candidate): number {
  const rules = RULES.filter((r) => r.wish.test(need))
  // A known good place for it (慕田峪 for 长城) beats one only named for it (the whole Great Wall's item).
  if (rules.some((r) => r.best?.test(label(c)))) return 4000 + c.sitelinks
  if (namedForWish(need, [c]).length) return 3000 + c.sitelinks
  const best = rules.some((r) => r.best?.test(label(c)))
  const named = rules.some((r) => r.place.test(label(c)))
  return (best ? 2000 : named ? 1000 : 0) + c.sitelinks
}

/**
 * For each wish, the one place that does it best, in the city of the trip that has it (orangutans in
 * Sabah, not the zoo of the first city): the pins for each city, in order.
 */
export function wishPicks(wishes: string[], perCity: Candidate[][]): string[][] {
  const out = perCity.map(() => [] as string[])
  const used = new Set<string>()
  for (const w of wishes) {
    let best: { city: number; c: Candidate; v: number } | null = null
    perCity.forEach((cands, city) => {
      for (const c of placesForWish(w, cands) ?? []) {
        // Out of a day's reach (the Great Wall's item sits hundreds of km away): not a pick.
        if (used.has(c.id) || isUnsafe(c) || (c.distanceFromCentreKm ?? 0) > 90) continue
        const v = fit(w, c)
        if (!best || v > best.v) best = { city, c, v }
      }
    })
    if (best) {
      const { city, c } = best as { city: number; c: Candidate }
      out[city]!.push(c.id)
      used.add(c.id)
    }
  }
  return out
}

/**
 * The wishes the finished plan does not do: a wish with a kind of place, where no visit on any day is
 * such a place; a named sight (`sights`: 长城, 故宫) no visit is named for. Other wishes the app cannot
 * look for are left out (never claimed either way).
 */
export function wishesMissed(wishes: string[], days: PlanDay[], candidates: Candidate[], sights: string[] = []): string[] {
  const visited = new Set(days.flatMap((d) => d.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => i.candidateId)))
  const visits = candidates.filter((c) => visited.has(c.id))
  return [...new Set([...wishes, ...sights])].filter((w) => {
    if (sights.includes(w) && !RULES.some((r) => r.wish.test(w))) return !namedForWish(w, visits).length
    const hits = placesForWish(w, candidates)
    return hits !== null && !hits.some((c) => visited.has(c.id))
  })
}
