import type { Category } from './types.js'

/**
 * Wikidata "instance of" (P31) classes the planner searches for, with the
 * preference categories they serve, whether they are mostly indoors, and a
 * rule-of-thumb visit length. Every QID below was checked against Wikidata
 * (English and Chinese labels) on 2026-11-30.
 *
 * Visit lengths are planning estimates by type of place, not data about the
 * specific place; the UI always labels them as estimates.
 */
export type TypeRule = {
  label: string
  categories: Category[]
  indoor?: boolean
  mealOnly?: boolean
  visitMin: number
  /** How much a typical place of this type is worth a visit (1 = normal). Generic city parks, squares or statues rank lower. */
  weight?: number
}

export const TYPE_RULES: Record<string, TypeRule> = {
  // History, religion and heritage. Churches, mosques and temple halls count as indoor: you visit them under a roof.
  Q839954: { label: 'archaeological site', categories: ['history'], visitMin: 75 },
  Q23413: { label: 'castle', categories: ['history', 'architecture'], visitMin: 90 },
  Q16560: { label: 'palace', categories: ['history', 'architecture'], visitMin: 90 },
  Q4989906: { label: 'monument', categories: ['history'], visitMin: 30, weight: 0.8 },
  Q44539: { label: 'temple', categories: ['history', 'architecture'], indoor: true, visitMin: 60 },
  Q16970: { label: 'church building', categories: ['history', 'architecture'], indoor: true, visitMin: 45, weight: 0.85 },
  Q2977: { label: 'cathedral', categories: ['history', 'architecture'], indoor: true, visitMin: 60 },
  Q163687: { label: 'basilica', categories: ['history', 'architecture'], indoor: true, visitMin: 60 },
  Q160742: { label: 'abbey', categories: ['history', 'architecture'], indoor: true, visitMin: 60 },
  Q32815: { label: 'mosque', categories: ['history', 'architecture'], indoor: true, visitMin: 45 },
  // The more exact kinds Wikidata often uses instead (the Mezquita of Córdoba is a "congregational mosque"
  // and a "Catholic cathedral" only): without them the best-known buildings were dropped as unknown.
  Q1454820: { label: 'congregational mosque', categories: ['history', 'architecture'], indoor: true, visitMin: 60 },
  Q56242215: { label: 'Catholic cathedral', categories: ['history', 'architecture'], indoor: true, visitMin: 60 },
  Q56242250: { label: 'Anglican cathedral', categories: ['history', 'architecture'], indoor: true, visitMin: 60 },
  Q1088552: { label: 'Catholic church building', categories: ['history', 'architecture'], indoor: true, visitMin: 45, weight: 0.85 },
  Q120560: { label: 'minor basilica', categories: ['history', 'architecture'], indoor: true, visitMin: 60 },
  Q2031836: { label: 'Eastern Orthodox church', categories: ['history', 'architecture'], indoor: true, visitMin: 45, weight: 0.85 },
  Q44613: { label: 'monastery', categories: ['history', 'architecture'], visitMin: 60 },
  Q34627: { label: 'synagogue', categories: ['history', 'architecture'], indoor: true, visitMin: 45, weight: 0.85 },
  Q845945: { label: 'Shinto shrine', categories: ['history'], visitMin: 60 },
  Q5393308: { label: 'Buddhist temple', categories: ['history', 'architecture'], indoor: true, visitMin: 60 },
  Q842402: { label: 'Hindu temple', categories: ['history', 'architecture'], indoor: true, visitMin: 45 },
  Q2680845: { label: 'Chinese temple', categories: ['history'], indoor: true, visitMin: 45 },
  Q1151612: { label: 'Taoist temple', categories: ['history'], indoor: true, visitMin: 45 },
  Q697295: { label: 'shrine', categories: ['history'], visitMin: 45 },
  Q199451: { label: 'pagoda', categories: ['history', 'architecture'], visitMin: 45 },
  Q180987: { label: 'stupa', categories: ['history'], visitMin: 45 },
  Q162875: { label: 'mausoleum', categories: ['history', 'architecture'], visitMin: 45 },
  Q57821: { label: 'fortification', categories: ['history'], visitMin: 75 },
  Q1785071: { label: 'fort', categories: ['history'], visitMin: 75 },
  Q1081138: { label: 'historic site', categories: ['history'], visitMin: 60, weight: 0.9 },
  Q109607: { label: 'ruins', categories: ['history'], visitMin: 60 },
  Q15243209: { label: 'historic district', categories: ['history', 'architecture'], visitMin: 90 },
  // Architecture and city sights
  Q2319498: { label: 'architectural landmark', categories: ['architecture'], visitMin: 45, weight: 1.1 },
  Q12518: { label: 'tower', categories: ['architecture'], visitMin: 45 },
  Q1440300: { label: 'observation tower', categories: ['architecture'], visitMin: 60 },
  // Petronas Towers, Taipei 101, Burj Khalifa: the city's best-known sights are often skyscrapers.
  Q11303: { label: 'skyscraper', categories: ['architecture'], visitMin: 60 },
  Q1349836: { label: 'twin towers', categories: ['architecture'], visitMin: 60 },
  // Reached when a trip asks for them ("滑雪", "葡萄酒"): a ski area is most of a day, a winery a visit.
  Q130003: { label: 'ski resort', categories: ['nature', 'adventure'], visitMin: 300, weight: 0.9 },
  Q156362: { label: 'winery', categories: ['food'], visitMin: 120, weight: 0.8 },
  Q22746: { label: 'wine region', categories: ['food', 'nature'], visitMin: 180, weight: 0.7 },
  // Only reached when a trip asks for islands ("跳岛", "海岛"): a half day out by boat.
  Q23442: { label: 'island', categories: ['nature'], visitMin: 240, weight: 0.8 },
  // Only reached through the city's best-known places (Petronas Towers): office towers are not searched for.
  Q18142: { label: 'high-rise building', categories: ['architecture'], visitMin: 45, weight: 0.7 },
  Q1021645: { label: 'office building', categories: ['architecture'], visitMin: 45, weight: 0.6 },
  Q177305: { label: 'observation deck', categories: ['architecture'], visitMin: 60 },
  Q12280: { label: 'bridge', categories: ['architecture'], visitMin: 30, weight: 0.7 },
  Q174782: { label: 'square', categories: ['architecture'], visitMin: 30, weight: 0.7 },
  Q179700: { label: 'statue', categories: ['history'], visitMin: 20, weight: 0.6 },
  Q24354: { label: 'theatre building', categories: ['architecture'], visitMin: 45 },
  Q570116: { label: 'tourist attraction', categories: [], visitMin: 60, weight: 1.1 },
  // Museums
  Q33506: { label: 'museum', categories: ['museums'], indoor: true, visitMin: 120 },
  Q207694: { label: 'art museum', categories: ['museums'], indoor: true, visitMin: 120 },
  Q1007870: { label: 'art gallery', categories: ['museums'], indoor: true, visitMin: 75 },
  Q16735822: { label: 'history museum', categories: ['museums', 'history'], indoor: true, visitMin: 120 },
  Q17431399: { label: 'national museum', categories: ['museums', 'history'], indoor: true, visitMin: 150 },
  Q1970365: { label: 'natural history museum', categories: ['museums', 'family'], indoor: true, visitMin: 120 },
  Q588140: { label: 'science museum', categories: ['museums', 'family'], indoor: true, visitMin: 120 },
  Q842478: { label: "children's museum", categories: ['museums', 'family'], indoor: true, visitMin: 120 },
  // Nature, relaxation and adventure
  Q22698: { label: 'park', categories: ['nature', 'relaxation', 'family'], visitMin: 60, weight: 0.55 },
  Q1107656: { label: 'garden', categories: ['nature', 'relaxation'], visitMin: 75 },
  Q15835: { label: 'Japanese garden', categories: ['nature', 'relaxation'], visitMin: 60 },
  Q167346: { label: 'botanical garden', categories: ['nature', 'relaxation', 'family'], visitMin: 90 },
  Q8502: { label: 'mountain', categories: ['nature', 'adventure'], visitMin: 240, weight: 0.7 },
  Q40080: { label: 'beach', categories: ['nature', 'relaxation'], visitMin: 120 },
  Q23397: { label: 'lake', categories: ['nature'], visitMin: 60, weight: 0.8 },
  Q34038: { label: 'waterfall', categories: ['nature', 'adventure'], visitMin: 60 },
  Q46169: { label: 'national park', categories: ['nature', 'adventure'], visitMin: 240, weight: 0.8 },
  Q179049: { label: 'nature reserve', categories: ['nature'], visitMin: 150, weight: 0.8 },
  Q35509: { label: 'cave', categories: ['nature', 'adventure'], visitMin: 75 },
  Q2143825: { label: 'hiking trail', categories: ['adventure', 'nature'], visitMin: 180, weight: 0.7 },
  Q6017969: { label: 'scenic viewpoint', categories: ['nature'], visitMin: 30 },
  Q106695446: { label: 'scenic area', categories: ['nature'], visitMin: 120 },
  Q177380: { label: 'hot spring', categories: ['relaxation'], visitMin: 120 },
  // Family
  Q43501: { label: 'zoo', categories: ['family', 'nature'], visitMin: 180 },
  Q2281788: { label: 'public aquarium', categories: ['family'], indoor: true, visitMin: 150 },
  Q194195: { label: 'amusement park', categories: ['family', 'adventure'], visitMin: 300 },
  Q2416723: { label: 'theme park', categories: ['family', 'adventure'], visitMin: 360 },
  Q740326: { label: 'water park', categories: ['family', 'adventure'], visitMin: 240 },
  // Shopping
  Q11315: { label: 'shopping center', categories: ['shopping'], indoor: true, visitMin: 120, weight: 0.5 },
  Q216107: { label: 'department store', categories: ['shopping'], indoor: true, visitMin: 90, weight: 0.55 },
  Q21000333: { label: 'shopping street', categories: ['shopping'], visitMin: 90 },
  Q62685721: { label: 'pedestrian street', categories: ['shopping'], visitMin: 60, weight: 0.8 },
  Q96288394: { label: 'shōtengai (shopping arcade street)', categories: ['shopping', 'food'], visitMin: 60 },
  Q330284: { label: 'marketplace', categories: ['shopping', 'food'], visitMin: 75 },
  Q132510: { label: 'market', categories: ['shopping', 'food'], visitMin: 75 },
  Q2080521: { label: 'market hall', categories: ['shopping', 'food'], indoor: true, visitMin: 75 },
  // Districts people walk around (Bukchon, Harajuku, Akihabara, a Chinatown). Only well-known ones are kept (see wikidataSource).
  Q123705: { label: 'neighborhood', categories: ['history', 'shopping'], visitMin: 90, weight: 0.85 },
  Q202509: { label: 'Chinatown', categories: ['history', 'shopping', 'food'], visitMin: 90 },
  // Food — used for meal suggestions
  Q11707: { label: 'restaurant', categories: ['food'], indoor: true, mealOnly: true, visitMin: 75 },
  Q1962840: { label: 'night market', categories: ['food', 'shopping'], mealOnly: true, visitMin: 90 },
  Q863425: { label: 'hawker centre', categories: ['food'], mealOnly: true, visitMin: 60 },
  Q18355750: { label: 'food hall', categories: ['food'], indoor: true, mealOnly: true, visitMin: 60 },
  Q1192284: { label: 'food court', categories: ['food'], indoor: true, mealOnly: true, visitMin: 60 },
}

/** Search groups: one Wikidata search each, so every preference gets its own share of results. */
export const SEARCH_GROUPS: Record<string, { types: string[]; limit: number }> = {
  sights: { types: ['Q570116', 'Q2319498', 'Q12518', 'Q1440300', 'Q11303', 'Q1349836', 'Q177305', 'Q12280', 'Q174782', 'Q15243209', 'Q16560', 'Q23413', 'Q4989906'], limit: 50 },
  history: {
    types: ['Q839954', 'Q44539', 'Q16970', 'Q2977', 'Q163687', 'Q160742', 'Q32815', 'Q1454820', 'Q56242215', 'Q120560', 'Q44613', 'Q845945', 'Q5393308', 'Q842402', 'Q2680845', 'Q1151612', 'Q697295', 'Q199451', 'Q180987', 'Q162875', 'Q57821', 'Q1785071', 'Q1081138', 'Q109607', 'Q179700'],
    limit: 50,
  },
  museums: { types: ['Q33506', 'Q207694', 'Q1007870', 'Q16735822', 'Q17431399', 'Q1970365', 'Q588140', 'Q842478', 'Q24354'], limit: 40 },
  outdoors: {
    types: ['Q22698', 'Q1107656', 'Q15835', 'Q167346', 'Q8502', 'Q40080', 'Q23397', 'Q34038', 'Q46169', 'Q179049', 'Q35509', 'Q2143825', 'Q6017969', 'Q106695446', 'Q177380'],
    limit: 40,
  },
  family: { types: ['Q43501', 'Q2281788', 'Q194195', 'Q2416723', 'Q740326', 'Q588140', 'Q842478'], limit: 25 },
  shopping: { types: ['Q11315', 'Q216107', 'Q21000333', 'Q62685721', 'Q330284', 'Q2080521', 'Q96288394', 'Q132510'], limit: 30 },
  // Markets, old quarters and famous neighbourhoods: walked through rather than "visited", and often what a city is known for.
  districts: { types: ['Q123705', 'Q202509', 'Q15243209', 'Q132510', 'Q96288394'], limit: 30 },
  food: { types: ['Q11707', 'Q1962840', 'Q863425', 'Q18355750', 'Q1192284', 'Q330284', 'Q2080521'], limit: 50 },
}

/** Which search groups to run for the chosen preferences (sights, history and food always run). */
export function groupsFor(prefs: Category[]): string[] {
  const g = new Set(['sights', 'history', 'food', 'districts'])
  const want = (c: Category[]) => prefs.length === 0 || c.some((x) => prefs.includes(x))
  if (want(['museums', 'history', 'family'])) g.add('museums')
  if (want(['nature', 'relaxation', 'adventure'])) g.add('outdoors')
  if (want(['family', 'adventure'])) g.add('family')
  if (want(['shopping', 'food'])) g.add('shopping')
  return [...g]
}

/** Combine the rules of all of a place's types. */
export function classify(typeIds: string[]): { categories: Category[]; indoor: boolean; mealOnly: boolean; visitMin: number; known: boolean; weight: number } {
  const rules = typeIds.map((t) => TYPE_RULES[t]).filter((r): r is TypeRule => Boolean(r))
  if (rules.length === 0) return { categories: [], indoor: false, mealOnly: false, visitMin: 60, known: false, weight: 1 }
  const categories = [...new Set(rules.flatMap((r) => r.categories))]
  return {
    categories,
    indoor: rules.some((r) => r.indoor),
    // A place that is both a restaurant and, say, a historic building is a sight.
    mealOnly: rules.every((r) => r.mealOnly),
    visitMin: Math.max(...rules.map((r) => r.visitMin)),
    known: true,
    // A place that is several things (park + historic site) counts as its most interesting type.
    weight: Math.max(...rules.map((r) => r.weight ?? 1)),
  }
}

// ---- What kind of outing a place is (worked out from its types, so older saved plans get it too) ----

type Typed = { typeIds: string[] }
const has = (c: Typed, set: Set<string>) => c.typeIds.some((t) => set.has(t))

/** Theme / amusement / water parks: a whole day on their own. */
const FULL_DAY = new Set(['Q2416723', 'Q194195', 'Q740326'])
export const isFullDay = (c: Typed) => has(c, FULL_DAY)

/** Mountains, national parks, nature reserves, hiking trails: a long outing in daylight, never on a travel day. */
const OUTING = new Set(['Q8502', 'Q46169', 'Q179049', 'Q2143825', 'Q23442'])
export const isOuting = (c: Typed) => has(c, OUTING) && !isFullDay(c)

/** A resort umbrella item ("Tokyo Disney Resort") next to the parks it contains. */
const RESORT = 'Q875157'
export const isResortUmbrella = (c: Typed) => c.typeIds.includes(RESORT) && isFullDay(c)

/**
 * Theatres and concert halls are worth it for a show, not for 45 minutes in the lobby: only places whose
 * every known type is a venue count (the Sydney Opera House is also an architectural landmark, so it stays).
 */
const SHOW_VENUE = new Set(['Q24354'])
export function isShowVenue(c: Typed): boolean {
  const known = c.typeIds.filter((t) => t in TYPE_RULES)
  return known.length > 0 && known.every((t) => SHOW_VENUE.has(t))
}

/** Markets and food streets: a visit there is also a meal. */
const SERVES_FOOD = new Set(['Q330284', 'Q132510', 'Q2080521', 'Q96288394', 'Q202509'])
export const servesFood = (c: Typed) => has(c, SERVES_FOOD)

/**
 * Places that usually close in the late afternoon (museums, galleries, zoos, aquariums, botanical and
 * Japanese gardens, palaces, castles). When their real hours are unknown the visit has to be over by then —
 * a cautious planning rule, not a fact about the place.
 */
const CLOSES_EARLY = new Set([
  'Q33506', 'Q207694', 'Q1007870', 'Q16735822', 'Q17431399', 'Q1970365', 'Q588140', 'Q842478',
  'Q43501', 'Q2281788', 'Q167346', 'Q15835', 'Q1107656', 'Q16560', 'Q23413',
  // Temples (most Buddhist temples in Japan, Korea and China close at 16:30–17:00; a QA plan had two at
  // 18:10 and 19:55). Shrines and churches are left out: many have grounds open all day.
  'Q44539', 'Q5393308',
])
export const USUAL_CLOSE_MIN = 17 * 60
export const closesEarly = (c: Typed) => has(c, CLOSES_EARLY)

/** Neighbourhood items that are also plain administrative areas (a Tokyo chōchō, a Korean dong). */
export const ADMIN_AREA = new Set(['Q5327369', 'Q56061', 'Q486972', 'Q490329', 'Q6763949', 'Q85988665', 'Q5327704'])

/** Districts, shopping streets and malls: better from late morning into the evening than at 9:00. */
const LATE_FRIENDLY = new Set(['Q123705', 'Q202509', 'Q21000333', 'Q62685721', 'Q96288394', 'Q11315', 'Q216107'])
export const isLateFriendly = (c: Typed) => has(c, LATE_FRIENDLY) && !servesFoodOnly(c)
const servesFoodOnly = (c: Typed) => c.typeIds.every((t) => SERVES_FOOD.has(t))

/** Broad families for variety (six museums of different kinds are still six museums). */
const FAMILY: Array<[string, Set<string>]> = [
  ['museum', new Set(['Q33506', 'Q207694', 'Q1007870', 'Q16735822', 'Q17431399', 'Q1970365', 'Q588140', 'Q842478'])],
  ['worship', new Set(['Q44539', 'Q16970', 'Q2977', 'Q163687', 'Q160742', 'Q32815', 'Q1454820', 'Q56242215', 'Q56242250', 'Q1088552', 'Q120560', 'Q2031836', 'Q44613', 'Q34627', 'Q845945', 'Q5393308', 'Q842402', 'Q2680845', 'Q1151612', 'Q697295', 'Q199451', 'Q180987'])],
  ['green', new Set(['Q22698', 'Q1107656', 'Q15835', 'Q167346'])],
  ['palace', new Set(['Q16560', 'Q23413', 'Q57821', 'Q1785071'])],
  ['shopping', new Set(['Q11315', 'Q216107', 'Q21000333', 'Q62685721', 'Q96288394', 'Q330284', 'Q132510', 'Q2080521', 'Q123705', 'Q202509'])],
]
export function familyOf(c: Typed): string | null {
  for (const [name, set] of FAMILY) if (has(c, set)) return name
  return null
}
export const NEIGHBORHOOD = 'Q123705'

type Named = Typed & { name: { zh: string | null; en: string | null } }
const nameText = (c: Named) => `${c.name.en ?? ''} ${c.name.zh ?? ''}`

/** Hotels, stations and airports are where people sleep and change trains, not sights. */
const NOT_A_SIGHT = new Set(['Q27686', 'Q55488', 'Q1339195', 'Q928830', 'Q494829', 'Q1248784', 'Q18543139', 'Q644371', 'Q4663385', 'Q1195942'])
const NOT_A_SIGHT_NAME = /\b(hotel|hostel|railway station|central station|train station|bus station|metro station|airport|terminal)\b|酒店|饭店|旅馆|火车站|中央车站|汽车站|地铁站|机场/i
export const notASight = (c: Named) => has(c, NOT_A_SIGHT) || NOT_A_SIGHT_NAME.test(nameText(c))

/** Kinds of place a traveller can rule out ("不要寺庙", "no temples"): matched by name and by type. */
export const AVOID_KINDS = {
  temple: { name: /\btemples?\b|\bshrines?\b|\bwat\b|\bpura\b|\bkuil\b|\btokong\b|寺|庙|神社|-ji\b|jinja|taisha|宫观/i, types: ['Q44539', 'Q842402', 'Q5393308', 'Q845945', 'Q2061186', 'Q1128397'] },
  church: { name: /\b(church|cathedral|chapel|basilica)\b|教堂/i, types: ['Q16970', 'Q2977', 'Q108325', 'Q163687', 'Q56242215', 'Q56242250', 'Q1088552', 'Q120560', 'Q2031836'] },
  mosque: { name: /\bmosque\b|\bmasjid\b|清真寺/i, types: ['Q32815', 'Q1454820'] },
  museum: { name: /museum|gallery|博物馆|美术馆|museo|musée/i, types: ['Q33506', 'Q207694'] },
  shopping: { name: /\bmall\b|shopping|market|商场|购物|市场|outlet/i, types: ['Q11315', 'Q330284'] },
} as const
export type AvoidKind = keyof typeof AVOID_KINDS
export const isKind = (c: Named, k: AvoidKind) => AVOID_KINDS[k].types.some((t) => c.typeIds.includes(t)) || AVOID_KINDS[k].name.test(nameText(c))

/** Churches and chapels (not temples or shrines): a trip sees a few, not six. */
const CHURCH_NAME = /\b(church|cathedral|chapel|basilica|kirke|kirkko|kyrka|kirche|dom|église|chiesa|iglesia|igreja)\b|教堂|礼拜堂/i
export const isChurch = (c: Named) => familyOf(c) === 'worship' && CHURCH_NAME.test(nameText(c))

/**
 * Places that close for the winter: amusement parks and outdoor botanical gardens (Linnanmäki, an
 * arctic-alpine garden under snow). Kept only when their recorded hours show them open.
 */
const SEASONAL = new Set(['Q194195', 'Q167346', 'Q1144661'])
const SEASONAL_NAME = /amusement park|theme park|botanic|botanisk|botaninen|tivoli|linnanmäki|游乐园|植物园/i
/** Winter-themed parks are made for the cold (Santa Claus Village, snow castles). */
const WINTER_THEMED = /santa|christmas|joulu|weihnacht|圣诞|snow ?(castle|village|land|park)|ice ?(hotel|park|bar)|snowman|winter ?(land|park|wonderland)|husky|reindeer|驯鹿|雪/i
export const closedInWinter = (c: Named & { openingHours?: string | null }) =>
  !c.openingHours && !WINTER_THEMED.test(nameText(c)) && (has(c, SEASONAL) || SEASONAL_NAME.test(nameText(c)))

/** Lakes and ponds: their map point is the middle of the water; only very famous ones are sights. */
const WATER = new Set(['Q23397', 'Q104093746', 'Q3253281', 'Q131681'])
export const isWater = (c: Typed) => has(c, WATER)
/** Summer places: beaches, bathing sites, water parks. */
const SUMMER = new Set(['Q40080', 'Q567998', 'Q740326'])
export const isSummerPlace = (c: Typed) => has(c, SUMMER)
/** Wild nature that needs daylight and a way in: mountains, national parks, reserves, trails, waterfalls, glaciers. */
const WILD = new Set(['Q8502', 'Q46169', 'Q179049', 'Q2143825', 'Q34038', 'Q35666', 'Q5421955'])
export const isWild = (c: Typed) => has(c, WILD)
/** Mountain peaks and volcanoes: looked at, not visited — only the famous ones (Matterhorn, Fuji) are stops. */
const PEAK = new Set(['Q8502', 'Q8072', 'Q212057', 'Q169358', 'Q1595289', 'Q207326'])
export const isPeak = (c: Typed) => has(c, PEAK)

/**
 * Places with no opening hours to check: districts, squares, streets, bridges, parks, viewpoints,
 * monuments and nature. Anything else without recorded hours (temples, shrines, museums, towers…) is
 * listed in the before-you-go check.
 */
const OPEN_ACCESS = new Set([
  'Q123705', // neighbourhood
  'Q174782', // square
  'Q79007', // street
  'Q34442', // road
  'Q12280', // bridge
  'Q22698', // park
  'Q6017969', // scenic viewpoint
  'Q4989906', // monument
  'Q179700', // statue
  'Q5003624', // memorial
  'Q8502', // mountain
  'Q23397', // lake
  'Q40080', // beach
  'Q34038', // waterfall
  'Q46169', // national park
  'Q2143825', // hiking trail
  'Q4022', // river
])
export const isOpenAccess = (c: Typed) => c.typeIds.length > 0 && c.typeIds.every((t) => OPEN_ACCESS.has(t) || ADMIN_AREA.has(t))

/** Cuisine tags (OpenStreetMap) that count as the country's own food; seafood and "regional" count anywhere. */
const LOCAL_CUISINE: Record<string, string[]> = {
  FI: ['finnish', 'sami', 'karelian', 'nordic', 'scandinavian'],
  NO: ['norwegian', 'sami', 'nordic', 'scandinavian'],
  SE: ['swedish', 'sami', 'nordic', 'scandinavian'],
  DK: ['danish', 'nordic', 'scandinavian', 'smorrebrod'],
  IS: ['icelandic', 'nordic'],
  JP: ['japanese', 'sushi', 'ramen', 'udon', 'soba', 'izakaya', 'yakitori', 'tempura', 'okonomiyaki', 'teppanyaki', 'kaiseki', 'tonkatsu'],
  KR: ['korean', 'bbq'],
  CN: ['chinese', 'cantonese', 'sichuan', 'hunan', 'dim_sum', 'noodle', 'hotpot'],
  TW: ['taiwanese', 'chinese', 'noodle'],
  HK: ['cantonese', 'chinese', 'dim_sum', 'noodle'],
  VN: ['vietnamese', 'pho', 'noodle'],
  TH: ['thai', 'noodle'],
  MY: ['malaysian', 'malay', 'chinese', 'indian', 'nyonya', 'noodle'],
  SG: ['singaporean', 'malay', 'chinese', 'indian', 'nyonya', 'noodle'],
  ID: ['indonesian', 'balinese'],
  PH: ['filipino'],
  IN: ['indian'],
  IT: ['italian', 'pizza', 'pasta', 'regional_italian'],
  FR: ['french', 'crepe', 'brasserie'],
  ES: ['spanish', 'tapas', 'catalan', 'basque'],
  PT: ['portuguese'],
  DE: ['german', 'bavarian'],
  AT: ['austrian', 'german'],
  CH: ['swiss'],
  GB: ['british', 'english', 'scottish', 'fish_and_chips', 'pub'],
  IE: ['irish', 'pub'],
  US: ['american', 'burger', 'bbq', 'diner'],
  AU: ['australian', 'modern_australian'],
  NZ: ['new_zealand', 'kiwi'],
  TR: ['turkish', 'kebab'],
  GR: ['greek'],
  MX: ['mexican', 'tacos'],
}
const ANYWHERE_LOCAL = ['regional', 'local', 'traditional', 'seafood', 'fish', 'coffee_shop', 'cafe', 'bakery']
/** Fast food and dishes from elsewhere, read from the name when no cuisine is recorded. */
const FOREIGN_NAME: Array<[RegExp, string]> = [
  [/burger/i, 'burger'],
  [/pizz/i, 'pizza'],
  [/kebab|shawarma|falafel|habibi/i, 'kebab'],
  [/\bph[oở]\b|việt|vietnam/i, 'vietnamese'],
  [/sushi/i, 'sushi'],
  [/teppanyaki|ramen/i, 'japanese'],
  [/\btaco|burrito/i, 'mexican'],
  [/dragon|panda|\bwok\b|china/i, 'chinese'],
  [/thai/i, 'thai'],
  [/curry|tandoori|masala/i, 'indian'],
]

/**
 * A place to eat that serves the country's own food (or seafood, a café, a bakery) — or at least nothing
 * marked as coming from elsewhere. Used when the traveller wants local food: Phở, burgers and pizza in
 * Helsinki do not count.
 */
/**
 * Whether a place to eat is marked as serving the travellers' diet: vegan places serve vegetarians too.
 * Unmarked places do not count — the app cannot know.
 */
export function servesDiet(c: { diet?: string[]; cuisine?: string[] }, diet: 'vegetarian' | 'vegan' | 'halal'): boolean {
  const has = new Set([...(c.diet ?? []), ...(c.cuisine ?? []).map((x) => x.toLowerCase())])
  if (diet === 'vegetarian') return has.has('vegetarian') || has.has('vegan')
  return has.has(diet)
}

export function servesLocalFood(c: { name: { zh: string | null; en: string | null }; cuisine?: string[] }, country: string | null): boolean {
  const own = [...(country ? (LOCAL_CUISINE[country] ?? []) : []), ...ANYWHERE_LOCAL]
  const tags = (c.cuisine ?? []).map((x) => x.toLowerCase())
  if (tags.length) return tags.some((t) => own.some((o) => t === o || t.includes(o)))
  const name = `${c.name.en ?? ''} ${c.name.zh ?? ''}`
  const foreign = FOREIGN_NAME.find(([re]) => re.test(name))
  return !foreign || own.includes(foreign[1])
}

/**
 * Places not open to visitors and dangerous to walk (the unrestored "wild" Great Wall at Jiankou, where
 * people have died): never planned, even when asked for by name — a restored, open section is chosen instead.
 */
const UNSAFE = /箭扣|野长城|未开放|未修缮|jiankou|wild (great )?wall|unrestored|not open to (the )?public|closed to (the )?public/i
export const isUnsafe = (c: { name: { zh: string | null; en: string | null }; description?: { zh: string | null; en: string | null } }) =>
  UNSAFE.test([c.name.zh, c.name.en, c.description?.zh, c.description?.en].filter(Boolean).join(' '))
