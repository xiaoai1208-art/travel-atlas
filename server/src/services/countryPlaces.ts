import type { ProviderFetcher } from '../providers/fetcher.js'
import { SEARCH_GROUPS } from '../planner/categories.js'
import type { Candidate, CandidateImage } from '../planner/types.js'
import { attachImages, describe } from '../planner/wikidataSource.js'
import { searchIds } from './landmarks.js'
import { isUsableImageFile } from './landmarks.js'
import { commonsCredits, fileNameFromWikidataUrl, sparql, toCommonsImage, zhSimplifiedTitles } from './wikimedia.js'

const qidOf = (uri: string) => uri.split('/').pop() ?? uri

/** The best-known real attractions anywhere in a country (Wikidata), ranked by how many Wikipedias cover them. */
export async function countryAttractions(fetcher: ProviderFetcher, countryQid: string, centre: [number, number], limit = 24): Promise<Candidate[]> {
  const scope = `haswbstatement:P17=${countryQid}`
  const ids = new Set<string>()
  // Sequential on purpose: Wikimedia rate-limits bursts.
  for (const g of ['sights', 'history', 'museums', 'outdoors', 'family']) {
    const { types } = SEARCH_GROUPS[g]
    for (const id of await searchIds(fetcher, `${scope} haswbstatement:${types.map((t) => `P31=${t}`).join('|')}`, 40)) ids.add(id)
  }
  for (const id of await searchIds(fetcher, `${scope} haswbstatement:P1435=Q9259`, 40)) ids.add(id) // World Heritage Sites
  if (ids.size === 0) return []
  const all = (await describe(fetcher, [...ids], centre)).filter((c) => !c.mealOnly)
  const top = all.sort((a, b) => b.sitelinks * (b.whs ? 1.3 : 1) - a.sitelinks * (a.whs ? 1.3 : 1)).slice(0, limit)
  await attachImages(fetcher, top, top.map((c) => c.id))
  return top
}

export type Dish = {
  id: string
  name: { zh: string | null; en: string | null }
  description: { zh: string | null; en: string | null }
  sitelinks: number
  /** Article URLs. */
  wikipedia: { zh: string | null; en: string | null }
  sourceUrl: string
  image: CandidateImage | null
}

// dish, food, cuisine item, rice dish, soup, dessert, noodle dish, bread, beverage, snack, cake, street food, sauce, curry, salad, porridge, drink, pastry
const DISH_TYPES = ['Q746549', 'Q2095', 'Q19861951', 'Q3075681', 'Q41415', 'Q182940', 'Q1778821', 'Q7802', 'Q40050', 'Q749316', 'Q13276', 'Q1316479', 'Q178359', 'Q81799', 'Q9266', 'Q192935', 'Q2920963', 'Q12737077']

/** Signature dishes and drinks of a country: Wikidata items whose "country of origin" is this country. */
export async function countryDishes(fetcher: ProviderFetcher, countryQid: string, limit = 12): Promise<Dish[]> {
  const query = `
SELECT ?d (SAMPLE(?sl) AS ?sitelinks) (SAMPLE(?img) AS ?image)
       (SAMPLE(?en) AS ?nameEn) (SAMPLE(?zhHans) AS ?nameZhHans) (SAMPLE(?zhCn) AS ?nameZhCn)
       (SAMPLE(?dEn) AS ?descEn) (SAMPLE(?dZh) AS ?descZh) (SAMPLE(?wEn) AS ?wikiEn) (SAMPLE(?wZh) AS ?wikiZh)
WHERE {
  ?d wdt:P495 wd:${countryQid} ; wikibase:sitelinks ?sl .
  ?d wdt:P31|wdt:P279 ?k .
  VALUES ?k { ${DISH_TYPES.map((q) => `wd:${q}`).join(' ')} }
  OPTIONAL { ?d wdt:P18 ?img }
  OPTIONAL { ?d rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?d rdfs:label ?zhHans FILTER(LANG(?zhHans) = "zh-hans") }
  OPTIONAL { ?d rdfs:label ?zhCn FILTER(LANG(?zhCn) = "zh-cn") }
  OPTIONAL { ?d schema:description ?dEn FILTER(LANG(?dEn) = "en") }
  OPTIONAL { ?d schema:description ?dZh FILTER(LANG(?dZh) = "zh-hans" || LANG(?dZh) = "zh-cn") }
  OPTIONAL { ?wEn schema:about ?d ; schema:isPartOf <https://en.wikipedia.org/> }
  OPTIONAL { ?wZh schema:about ?d ; schema:isPartOf <https://zh.wikipedia.org/> }
}
GROUP BY ?d
ORDER BY DESC(?sitelinks)
LIMIT ${limit}`
  const { rows } = await sparql(fetcher, query)
  const dishes: Dish[] = []
  const files: string[] = []
  for (const r of rows) {
    const id = qidOf(r.d!.value)
    const nameEn = r.nameEn?.value ?? null
    const nameZh = r.nameZhHans?.value ?? r.nameZhCn?.value ?? null
    if (!nameEn && !nameZh) continue
    const file = r.image?.value ? fileNameFromWikidataUrl(r.image.value) : null
    const usable = file && isUsableImageFile(file) ? file : null
    if (usable) files.push(usable)
    dishes.push({
      id,
      name: { zh: nameZh, en: nameEn },
      description: { zh: r.descZh?.value ?? null, en: r.descEn?.value ?? null },
      sitelinks: Number(r.sitelinks?.value ?? 0),
      wikipedia: { zh: r.wikiZh?.value ?? null, en: r.wikiEn?.value ?? null },
      sourceUrl: `https://www.wikidata.org/wiki/${id}`,
      image: usable ? { file: usable, url: '', author: null, licence: null, licenceUrl: null, sourceUrl: '' } : null,
    })
  }
  // Dishes with a Chinese Wikipedia article but no Simplified label: use the converted article title.
  const noZh = dishes.filter((d) => !d.name.zh && d.wikipedia.zh)
  if (noZh.length) {
    try {
      const titleOf = (u: string) => decodeURIComponent(u.split('/wiki/')[1] ?? '').replace(/_/g, ' ')
      const conv = await zhSimplifiedTitles(fetcher, noZh.map((d) => titleOf(d.wikipedia.zh!)))
      for (const d of noZh) d.name.zh = conv.get(titleOf(d.wikipedia.zh!)) ?? null
    } catch {
      // keep the English name
    }
  }
  if (files.length) {
    try {
      const credits = await commonsCredits(fetcher, files)
      for (const d of dishes) {
        if (!d.image) continue
        if (!credits.get(d.image.file)) {
          d.image = null // no attribution available → photo not shown
          continue
        }
        const img = toCommonsImage(d.image.file, credits, 500)
        d.image = { file: img.file, url: img.url, author: img.author, licence: img.licence, licenceUrl: img.licenceUrl, sourceUrl: img.sourceUrl }
      }
    } catch {
      for (const d of dishes) d.image = null
    }
  }
  return dishes
}
