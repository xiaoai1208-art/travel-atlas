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
  Q8502: { label: 'mountain', categories: ['nature', 'adventure'], visitMin: 180, weight: 0.8 },
  Q40080: { label: 'beach', categories: ['nature', 'relaxation'], visitMin: 120 },
  Q23397: { label: 'lake', categories: ['nature'], visitMin: 60, weight: 0.8 },
  Q34038: { label: 'waterfall', categories: ['nature', 'adventure'], visitMin: 60 },
  Q46169: { label: 'national park', categories: ['nature', 'adventure'], visitMin: 180 },
  Q179049: { label: 'nature reserve', categories: ['nature'], visitMin: 120 },
  Q35509: { label: 'cave', categories: ['nature', 'adventure'], visitMin: 75 },
  Q2143825: { label: 'hiking trail', categories: ['adventure', 'nature'], visitMin: 150, weight: 0.7 },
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
  Q330284: { label: 'marketplace', categories: ['shopping', 'food'], visitMin: 75 },
  Q2080521: { label: 'market hall', categories: ['shopping', 'food'], indoor: true, visitMin: 75 },
  // Food — used for meal suggestions
  Q11707: { label: 'restaurant', categories: ['food'], indoor: true, mealOnly: true, visitMin: 75 },
  Q1962840: { label: 'night market', categories: ['food', 'shopping'], mealOnly: true, visitMin: 90 },
  Q863425: { label: 'hawker centre', categories: ['food'], mealOnly: true, visitMin: 60 },
  Q18355750: { label: 'food hall', categories: ['food'], indoor: true, mealOnly: true, visitMin: 60 },
  Q1192284: { label: 'food court', categories: ['food'], indoor: true, mealOnly: true, visitMin: 60 },
}

/** Search groups: one Wikidata search each, so every preference gets its own share of results. */
export const SEARCH_GROUPS: Record<string, { types: string[]; limit: number }> = {
  sights: { types: ['Q570116', 'Q2319498', 'Q12518', 'Q1440300', 'Q177305', 'Q12280', 'Q174782', 'Q15243209', 'Q16560', 'Q23413', 'Q4989906'], limit: 50 },
  history: {
    types: ['Q839954', 'Q44539', 'Q16970', 'Q2977', 'Q163687', 'Q160742', 'Q32815', 'Q845945', 'Q5393308', 'Q842402', 'Q2680845', 'Q1151612', 'Q697295', 'Q199451', 'Q180987', 'Q162875', 'Q57821', 'Q1785071', 'Q1081138', 'Q109607', 'Q179700'],
    limit: 50,
  },
  museums: { types: ['Q33506', 'Q207694', 'Q1007870', 'Q16735822', 'Q17431399', 'Q1970365', 'Q588140', 'Q842478', 'Q24354'], limit: 40 },
  outdoors: {
    types: ['Q22698', 'Q1107656', 'Q15835', 'Q167346', 'Q8502', 'Q40080', 'Q23397', 'Q34038', 'Q46169', 'Q179049', 'Q35509', 'Q2143825', 'Q6017969', 'Q106695446', 'Q177380'],
    limit: 40,
  },
  family: { types: ['Q43501', 'Q2281788', 'Q194195', 'Q2416723', 'Q740326', 'Q588140', 'Q842478'], limit: 25 },
  shopping: { types: ['Q11315', 'Q216107', 'Q21000333', 'Q62685721', 'Q330284', 'Q2080521'], limit: 30 },
  food: { types: ['Q11707', 'Q1962840', 'Q863425', 'Q18355750', 'Q1192284', 'Q330284', 'Q2080521'], limit: 50 },
}

/** Which search groups to run for the chosen preferences (sights, history and food always run). */
export function groupsFor(prefs: Category[]): string[] {
  const g = new Set(['sights', 'history', 'food'])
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
