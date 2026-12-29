import type { AppContext } from '../context.js'
import { getCountry } from '../data/countries.js'
import { publicHolidays } from '../services/holidays.js'
import { searchCities } from '../services/geocode.js'
import { searchIds } from '../services/landmarks.js'
import { itemNames } from '../services/wikimedia.js'
import { ProviderError } from '../lib/errors.js'
import { completeJson } from './llm.js'
import { basesPrompt, basesSchema } from './prompts.js'
import { arrangeBases, auroraAt, daylightNotes, holidayNotes, longHaul, splitDays } from './timeCheck.js'
import { weightedDays } from './textRules.js'
import { haversineKm } from '../planner/geo.js'
import type { Base } from './timeCheck.js'
import type { Brief, CheckBase, CheckCard, CitySuggestion, TimeNote } from './types.js'

type Lang = 'zh' | 'en'
type Resolve = (name: string, country: string | null) => Promise<CitySuggestion | null>

/** Wishes that are done during the day and get a slot in the plan (to book locally). */
export const SLOT_KINDS = new Set(['whales', 'skiing', 'reindeer', 'husky', 'fishing', 'hot_spring', 'diving', 'hiking', 'snow', 'christmas', 'other'])

export type TripCheck = {
  card: CheckCard
  /** The bases to plan, in order, with their days (null: keep the caller's cities). */
  cities: CitySuggestion[] | null
  lengths: number[] | null
  /** For each base, the wishes (indices into brief.experiences) done there. */
  covers: number[][]
  /** Bases where the aurora is wished for and possible (dark nights, near the auroral zone). */
  aurora: number[]
}

/**
 * The trip check before planning. With must-do experiences, the AI turns them into bases (several per
 * country when the wishes need it); each base is looked up on the map. The app then orders the bases
 * and moves their borders so that a dated wish (Christmas) falls in the right base and moves avoid
 * public holidays, and computes the time notes from data.
 */
export async function checkTrip(
  ctx: AppContext,
  b: Brief,
  dates: string[],
  lang: Lang,
  opts: {
    resolve: Resolve
    fixed: Array<{ city: CitySuggestion; days: number | null }>
    notes: TimeNote[]
    assumptions: string[]
    /** The first / last day is only the flight out / home. */
    travelDays?: { out: boolean; home: boolean }
    /** The traveller gave the whole route ("A → B → C"): bases stay exactly those, wishes are matched to them. */
    route?: boolean
  },
): Promise<TripCheck> {
  const wishes = b.experiences ?? []
  const card: CheckCard = { type: 'check', assumptions: opts.assumptions, bases: [], unmet: [], route: [], time: [...opts.notes], flex: null, food: [], season: [] }
  let cities: CitySuggestion[] = opts.fixed.map((f) => f.city)
  let wanted: Array<number | null> = opts.fixed.map((f) => f.days)
  let covers: number[][] = cities.map(() => [])
  let whys: string[] = cities.map(() => '')
  let fromAi = false

  // The AI chooses bases for the wishes, or for the countries when no city is named ("北欧四国 10 天").
  const countries = b.countries?.length ? b.countries : b.countryCode ? [b.countryCode] : []
  if (wishes.length || (!opts.fixed.length && countries.length)) {
    try {
      const list = wishes.length ? wishes.map((w, i) => `${i}. ${w.need} (${w.kind}${w.top ? ', TOP PRIORITY' : ''})`).join('\n') : 'none named: choose what suits the season and the days, and say why in "why"'
      const ask = () => completeJson<{
        bases?: Array<{ name?: string; country?: string; days?: number; why?: string; covers?: number[] }>
        unmet?: Array<{ need?: number; why?: string }>
        food?: Array<{ city?: string; dishes?: string[] }>
        season?: Array<{ need?: number; note?: string }>
        skipped?: Array<{ name?: string; why?: string }>
      }>(
        ctx.fetcher,
        ctx.env,
        [
          { role: 'system', content: basesPrompt(lang) },
          {
            role: 'user',
            content: [
              `Wishes:\n${list}`,
              `Countries: ${countries.join(', ') || 'not fixed'}`,
              `Trip: ${dates.length} days, ${dates[0]} to ${dates[dates.length - 1]}; ${b.travellers ?? '?'} travellers; flying from ${b.origin || 'unknown'}`,
              b.budget ? `Budget: ${b.budget} ${b.currency ?? ''} ${b.budgetBasis === 'per_person' ? 'per person' : 'in all'}` : '',
              b.notes ? `Other wishes: ${b.notes}` : '',
              b.allergies?.length ? `ALLERGIES: ${b.allergies.join(', ')} (serious) — no dish in "food" may usually contain them (pad thai and satay contain peanuts).` : '',
              b.diet ? `Diet: ${b.diet} — every dish in "food" must be ${b.diet} (no meat, fish, seafood${b.diet === 'vegan' ? ', egg or dairy' : ''}${b.diet === 'halal' ? ' — no pork or alcohol' : ''}).` : '',
              opts.fixed.length ? `Fixed: ${opts.fixed.map((f) => `${f.city.nameEn ?? f.city.name}${f.days ? ` ${f.days} days` : ''}`).join(', ')}` : '',
              opts.route ? 'The traveller gave this ROUTE: use exactly these bases in this order, add none, and put each wish on every base of the route where it can be done (a wish may go to several bases).' : '',
              opts.travelDays?.out || opts.travelDays?.home ? `Day 1${opts.travelDays.out ? ' (flight out)' : ''} and the last day${opts.travelDays.home ? ' (flight home)' : ''} are travel only.` : '',
            ]
              .filter(Boolean)
              .join('\n'),
          },
        ],
        1400,
        basesSchema,
      )
      // The free AI tier allows a few calls a minute: one patient retry when it is busy.
      const out = await ask().catch(async (e) => {
        if (!(e instanceof ProviderError && (e.code === 'provider_rate_limited' || e.code === 'provider_quota_exceeded'))) throw e
        await new Promise((r) => setTimeout(r, 12_000))
        return ask()
      })
      const valid = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < wishes.length
      const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\-'’.]/g, '')
      const isFixed = (name: string) => opts.fixed.find((f) => [f.city.name, f.city.nameEn ?? ''].some((n) => n && norm(n) === norm(name)))
      const found: Array<{ city: CitySuggestion; days: number | null; covers: number[]; why: string }> = []
      for (const x of (out.bases ?? []).slice(0, 8)) {
        if (typeof x.name !== 'string' || !x.name.trim()) continue
        const fixedHit = isFixed(x.name)
        const code = typeof x.country === 'string' && getCountry(x.country.toUpperCase()) ? x.country.toUpperCase() : null
        let city: CitySuggestion | null = fixedHit?.city ?? null
        if (!city) {
          try {
            city = await opts.resolve(x.name.trim(), code)
          } catch {
            city = null
          }
        }
        if (!city || found.some((f) => f.city === city || (f.city.wikidataId && f.city.wikidataId === city!.wikidataId))) continue
        const days = fixedHit?.days ?? (typeof x.days === 'number' && x.days >= 1 ? Math.round(x.days) : null)
        found.push({ city, days, covers: (x.covers ?? []).filter(valid), why: typeof x.why === 'string' ? x.why.slice(0, 200) : '' })
      }
      // Every city the traveller named must still be there; otherwise only the wishes are mapped to them.
      // A whole route given by the traveller is never changed: the AI's bases only tell which wish goes where.
      const keepsFixed = !opts.route && opts.fixed.every((f) => found.some((x) => x.city === f.city))
      if (found.length && keepsFixed) {
        fromAi = found.length > opts.fixed.length || !opts.fixed.length
        cities = found.map((f) => f.city)
        wanted = found.map((f) => f.days)
        covers = found.map((f) => f.covers)
        whys = found.map((f) => f.why)
      } else if (opts.fixed.length) {
        // Each of the AI's bases counts for the traveller's city it is (same name, or within 60 km on the map:
        // "Saariselka" = "萨里塞尔卡"), so its wishes are not lost to a spelling.
        covers = cities.map(() => [])
        whys = cities.map(() => '')
        for (const f of found) {
          const k = cities.findIndex((c) => c === f.city || (c.wikidataId && c.wikidataId === f.city.wikidataId) || haversineKm(c.latlng, f.city.latlng) <= 60)
          if (k < 0) continue
          covers[k] = [...new Set([...covers[k]!, ...f.covers])]
          if (!whys[k] && f.why) whys[k] = f.why
        }
      }
      card.unmet = (out.unmet ?? []).filter((u) => valid(u.need) && typeof u.why === 'string').map((u) => ({ need: wishes[u.need!]!.need, why: u.why!.slice(0, 200) }))
      card.food = (out.food ?? [])
        .filter((f) => typeof f.city === 'string' && Array.isArray(f.dishes))
        .map((f) => ({ city: cityLabel(f.city!, cities), dishes: f.dishes!.filter((d): d is string => typeof d === 'string').filter((d) => (!b.diet || fitsDiet(d, b.diet)) && freeOfAllergens(d, [...(b.allergies ?? []), ...(b.noFoods ?? [])])).map((d) => d.slice(0, 40)).slice(0, 4) }))
        .filter((f) => f.dishes.length)
        .slice(0, 8)
      // Countries or regions left out on purpose (too few days, wrong season), with the reason.
      for (const x of out.skipped ?? []) if (typeof x.name === 'string' && typeof x.why === 'string') card.unmet.push({ need: x.name.slice(0, 60), why: x.why.slice(0, 200) })
      card.season = (out.season ?? []).filter((x) => valid(x.need) && typeof x.note === 'string').map((x) => ({ need: wishes[x.need!]!.need, note: x.note!.slice(0, 200) }))
    } catch (e) {
      // Without the AI step the trip is planned from the cities as they are; the time checks still run.
      console.warn('[assistant] bases step failed:', e instanceof Error ? e.message : e)
    }
  }

  if (!cities.length) return { card, cities: null, lengths: null, covers: [], aurora: [] }
  await checkSkiing(ctx, wishes, cities, covers, wanted, whys, card, lang, opts.resolve, (!!opts.fixed.length && !fromAi) || !!opts.route, dates.length)
  // Wishes the data can place on its own (reindeer in Lapland, whales and sea fishing from a far-north
  // harbour): added where the AI left them out, so a route that can do them never says it cannot.
  fillByData(wishes, cities, covers)
  // Days per base: as the traveller said; otherwise by the wishes done there (a base that only connects gets
  // a day), never shared out evenly. The flight-only days go to the first and last base.
  const travel = (opts.travelDays?.out ? 1 : 0) + (opts.travelDays?.home ? 1 : 0)
  const saidDays = opts.fixed.length === cities.length && opts.fixed.some((f) => f.days) ? opts.fixed.map((f) => f.days) : null
  let lengths0: number[]
  if (cities.length > dates.length) lengths0 = cities.map(() => 1)
  else if (saidDays) lengths0 = splitDays(dates.length, saidDays)
  else if (wishes.length && cities.length > 1 && dates.length - travel >= cities.length) {
    lengths0 = weightedDays(dates.length - travel, covers, wishes, cities.map(() => null))
    if (opts.travelDays?.out) lengths0[0]!++
    if (opts.travelDays?.home) lengths0[lengths0.length - 1]!++
  } else lengths0 = splitDays(dates.length, wanted)
  if (cities.length > dates.length) return { card, cities: null, lengths: null, covers: [], aurora: [] }

  // Public holidays of every country of the trip (Nager.Date).
  const byCountry: Record<string, Record<string, string>> = {}
  for (const cc of new Set(cities.map((c) => c.countryCode).filter((x): x is string => !!x))) {
    byCountry[cc] = {}
    for (const y of new Set(dates.map((d) => d.slice(0, 4)))) {
      try {
        Object.assign(byCountry[cc], await publicHolidays(ctx.fetcher, cc, Number(y)))
      } catch {
        // without it, moving days are not checked against holidays
      }
    }
  }
  const holidayOf = (cc: string | null, d: string) => (cc ? (byCountry[cc]?.[d] ?? null) : null)
  // The traveller's own order and lengths are kept when they fixed both; otherwise the app arranges.
  const fixedAll = !fromAi && opts.fixed.length > 0 && opts.fixed.every((f) => f.days)
  const dated = wishes.map((w, i) => ({ index: i, kind: w.kind })).filter((w) => w.kind === 'christmas')
  const bases: Base[] = cities.map((c, i) => ({ name: c.name, country: c.countryCode, days: lengths0[i]!, covers: covers[i] ?? [], latlng: c.latlng }))
  const arranged = fixedAll
    ? (() => {
        let cur = 0
        return { bases: bases.map((x) => ({ ...x, start: dates[cur]!, end: dates[(cur += x.days) - 1]! })), misplaced: [], moved: [] }
      })()
    : arrangeBases(bases, dates, dated, holidayOf)
  // Back to the cities in the new order.
  const order = arranged.bases.map((x) => bases.findIndex((y) => y.name === x.name && y.latlng === x.latlng))
  const outCities = order.map((i) => cities[i]!)
  const outCovers = order.map((i) => covers[i] ?? [])
  const outWhy = order.map((i) => whys[i] ?? '')

  card.bases = arranged.bases.map((x, k): CheckBase => ({
    name: outCities[k]!.name,
    country: outCities[k]!.countryCode,
    dates: { start: x.start, end: x.end },
    nights: x.days - (k === arranged.bases.length - 1 ? 1 : 0),
    why: outWhy[k]!,
    covers: outCovers[k]!.map((i) => wishes[i]!.need),
  }))
  // Christmas is where the traveller is on 24–25 December (the dates decide, not the AI's guess).
  const xmas = wishes.findIndex((w) => w.kind === 'christmas')
  if (xmas >= 0) {
    const eve = dates.find((d) => d.endsWith('-12-24')) ?? dates.find((d) => d.endsWith('-12-25'))
    arranged.bases.forEach((x, k) => {
      const here = !!eve && x.start <= eve && x.end >= eve
      outCovers[k] = here ? [...new Set([...outCovers[k]!, xmas])] : outCovers[k]!.filter((i) => i !== xmas)
      card.bases[k] = { ...card.bases[k]!, covers: outCovers[k]!.map((i) => wishes[i]!.need) }
    })
    // Christmas now sits in the right base: the "misplaced" note no longer applies.
    if (eve) arranged.misplaced = arranged.misplaced.filter((m) => m.index !== xmas)
  }

  for (const m of arranged.misplaced) card.time.push({ kind: 'event_misplaced', need: wishes[m.index]!.need, date: m.date, base: card.bases.find((x) => x.dates && x.dates.start <= m.date && x.dates.end >= m.date)?.name ?? '' })
  card.time.push(...holidayNotes(byCountry, dates))
  for (const mv of arranged.moved) card.time.push({ kind: 'transfer_holiday', date: mv.date, holiday: mv.holiday })
  const aurora: number[] = []
  const wantsAurora = wishes.findIndex((w) => w.kind === 'aurora')
  const auroraOf = arranged.bases.map((x) => auroraAt(outCities[arranged.bases.indexOf(x)]!.latlng, dates.filter((d) => d >= x.start && d <= x.end)))
  // Where the aurora is planned: the bases in or near the auroral zone; the farther ones ("sometimes",
  // Helsinki, Oslo) only when no base on the trip is better.
  const anyGood = auroraOf.some((a) => a.dark && a.chance === 'good')
  arranged.bases.forEach((x, k) => {
    const ds = dates.filter((d) => d >= x.start && d <= x.end)
    card.time.push(...daylightNotes(outCities[k]!.name, outCities[k]!.latlng, ds))
    if (wantsAurora >= 0) {
      const a = auroraOf[k]!
      if (!a.dark) card.time.push({ kind: 'aurora_too_bright', city: outCities[k]!.name })
      else card.time.push({ kind: 'aurora', city: outCities[k]!.name, ...a })
      const can = a.dark && (a.chance === 'good' || (a.chance === 'sometimes' && !anyGood))
      // The same data decides the base's wishes: a base with a real chance covers the aurora, one without does not.
      outCovers[k] = can ? [...new Set([...outCovers[k]!, wantsAurora])] : outCovers[k]!.filter((i) => i !== wantsAurora)
      card.bases[k] = { ...card.bases[k]!, covers: outCovers[k]!.map((i) => wishes[i]!.need) }
      if (can) aurora.push(k)
    }
  })
  // A base's sentence must not promise a wish the data took away (or forget one it added).
  card.bases = card.bases.map((x, k) => ({ ...x, why: consistentWhy(x.why, outCovers[k]!, wishes, lang) }))
  // Wishes no base covers: say why, from the data — never a blank, never one template for all.
  wishes.forEach((w, i) => {
    if (outCovers.some((c) => c.includes(i))) {
      card.unmet = card.unmet.filter((u) => u.need !== w.need)
      return
    }
    const known = card.unmet.find((u) => u.need === w.need)
    const why = whyNot(w, outCities, dates, lang)
    if (!known) card.unmet.push({ need: w.need, why })
    else if (!known.why) known.why = why
  })
  // The whole trip too bright: the aurora cannot be seen at all on these dates.
  if (wantsAurora >= 0 && aurora.length === 0) {
    const need = wishes[wantsAurora]!.need
    const dark = card.time.some((t) => t.kind === 'aurora')
    const why = dark ? AURORA_FAR[lang] : AURORA_BRIGHT[lang]
    card.unmet = [...card.unmet.filter((u) => u.need !== need), { need, why }]
  }
  // A top wish that depends on the weather: stay put several nights at the best base and decide each evening.
  const top = wishes.findIndex((w) => w.top && w.kind === 'aurora')
  if (top >= 0 && aurora.length) {
    // More nights help, and so does being deeper in the auroral zone (Tromsø over Rovaniemi for one night less).
    const magOf = (k: number) => auroraAt(outCities[k]!.latlng, [arranged.bases[k]!.start]).magLat
    const score = (k: number) => card.bases[k]!.nights + Math.max(0, Math.abs(magOf(k)) - 62) * 0.5
    const best = aurora.reduce((p, k) => (score(k) > score(p) ? k : p), aurora[0]!)
    card.flex = { need: wishes[top]!.need, base: card.bases[best]!.name, nights: card.bases[best]!.nights }
  }

  // Long flights from home: estimate the time they take out of the first and last days.
  if (b.origin) {
    try {
      const home = (await searchCities(ctx.fetcher, b.origin, lang, {}))[0]
      if (home) {
        const there = longHaul({ name: b.origin, latlng: home.latlng }, { name: outCities[0]!.name, latlng: outCities[0]!.latlng })
        if (there) card.time.push(there)
      }
    } catch {
      // optional
    }
  }
  return { card, cities: outCities, lengths: arranged.bases.map((x) => x.days), covers: outCovers, aurora }
}

const SKI_NEAR = {
  zh: (names: string) => `这些基地附近 40 km 内在 Wikidata 上没有滑雪场。离基地 200 km 内的滑雪场：${names}——可以把其中一个加成基地。`,
  en: (names: string) => `No ski resort within 40 km of these bases on Wikidata. Ski resorts within 200 km: ${names} — consider one of them as a base.`,
}
const SKI_NONE = {
  zh: '这些基地附近在 Wikidata 上找不到滑雪场：想滑雪请加一个滑雪小镇做基地。',
  en: 'No ski resort near these bases on Wikidata: add a ski town as a base to ski.',
}
const AURORA_BRIGHT = {
  zh: '这些日子北方的夜里不够黑（夏天的白夜或午夜太阳，按日期和纬度计算），看不到极光。想看极光请改到 9 月到次年 3 月前后；这次可以改看午夜太阳。',
  en: 'The nights up north are not dark on these dates (summer light nights or midnight sun, computed from the dates and latitude), so no aurora. For the aurora go between about September and March; on this trip, enjoy the midnight sun instead.',
}
const AURORA_FAR = {
  zh: '这些城市离极光带太远（按地磁纬度计算），基本看不到极光：想看要去更北的地方（如挪威北部、芬兰拉普兰、冰岛）。',
  en: 'These cities are too far from the auroral zone (computed from geomagnetic latitude): go further north (northern Norway, Finnish Lapland, Iceland) for a real chance.',
}

/**
 * Skiing needs a ski resort: checked on Wikidata (ski resort, Q130003) within 40 km of each base that
 * claims it. When none has one, the resorts within 200 km are looked up; unless the traveller fixed the
 * cities, the best-known one becomes a base of its own (days taken from the longest base), otherwise
 * they are named in "not possible".
 */
async function checkSkiing(
  ctx: AppContext,
  wishes: NonNullable<Brief['experiences']>,
  cities: CitySuggestion[],
  covers: number[][],
  wanted: Array<number | null>,
  whys: string[],
  card: CheckCard,
  lang: Lang,
  resolve: Resolve,
  fixed: boolean,
  tripDays: number,
) {
  const ski = wishes.findIndex((w) => w.kind === 'skiing')
  if (ski < 0) return
  const near = (ll: [number, number], km: number, n: number) => searchIds(ctx.fetcher, `nearcoord:${km}km,${ll[0]},${ll[1]} haswbstatement:P31=Q130003`, n)
  try {
    // A ski town (a resort within 15 km: Saariselkä, Levi) is where skiing goes — not a capital with a
    // small slope 30 km out, whatever the AI chose.
    // The closest slopes win: a resort within 5 km of town (Saariselkä, Rovaniemi) before one within 15 km
    // (Oslo's Tryvann), so capitals do not get skiing when a ski town is on the route.
    for (const km of [5, 15]) {
      const close = await Promise.all(cities.map(async (c) => (await near(c.latlng, km, 1)).length > 0))
      if (close.some(Boolean)) {
        cities.forEach((_, k) => (covers[k] = close[k] ? [...new Set([...covers[k]!, ski])] : covers[k]!.filter((i) => i !== ski)))
        return
      }
    }
    for (const [k, cov] of covers.entries()) if (cov.includes(ski) && (await near(cities[k]!.latlng, 40, 3)).length === 0) covers[k] = cov.filter((i) => i !== ski)
    if (covers.some((c) => c.includes(ski))) return
    // A base that already has a resort nearby covers it, even if the AI did not say so.
    for (const [k, c] of cities.entries()) if ((await near(c.latlng, 40, 3)).length) return void covers[k]!.push(ski)
    const ids = [...new Set((await Promise.all(cities.map((c) => near(c.latlng, 200, 4)))).flat())].slice(0, 6)
    const labels = ids.length ? await itemNames(ctx.fetcher, ids) : new Map()
    const label = (id: string) => (lang === 'zh' ? (labels.get(id)?.zh ?? labels.get(id)?.en) : (labels.get(id)?.en ?? labels.get(id)?.zh)) ?? ''
    const need = wishes[ski]!.need
    const longest = wanted.reduce<number>((p, w, i) => ((w ?? 0) > (wanted[p] ?? 0) ? i : p), 0)
    if (!fixed && ids.length && cities.length < tripDays && (wanted[longest] ?? 0) >= 5) {
      // The resort's town as a base: found on the map by the resort's English name ("Levi", "Ylläs").
      const en = labels.get(ids[0]!)?.en?.replace(/\s*(ski resort|ski centre|ski center|skiing centre)$/i, '')
      const town = en ? await resolve(en, null) : null
      if (town && !cities.some((c) => c.wikidataId && c.wikidataId === town.wikidataId)) {
        const take = Math.min(3, (wanted[longest] ?? 0) - 2)
        wanted[longest] = (wanted[longest] ?? 0) - take
        cities.splice(longest + 1, 0, town)
        wanted.splice(longest + 1, 0, take)
        covers.splice(longest + 1, 0, [ski])
        whys.splice(longest + 1, 0, SKI_ADDED[lang](label(ids[0]!) || en!))
        return
      }
    }
    const names = ids.map(label).filter(Boolean)
    card.unmet = [...card.unmet.filter((u) => u.need !== need), { need, why: names.length ? SKI_NEAR[lang](names.join(lang === 'zh' ? '、' : ', ')) : SKI_NONE[lang] }]
  } catch {
    // Wikidata could not be asked: keep the AI's choice.
  }
}

const SKI_ADDED = {
  zh: (name: string) => `滑雪：原来的基地附近没有滑雪场（Wikidata），所以加上 ${name} 所在的小镇做基地。`,
  en: (name: string) => `Skiing: no ski resort near the other bases (Wikidata), so the town of ${name} is added as a base.`,
}

/** The AI writes base names in English; the card shows the name the trip uses (Chinese on Chinese trips). */
function cityLabel(name: string, cities: CitySuggestion[]): string {
  const norm = (x: string) => x.toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\-'’.]/g, '')
  const n = norm(name)
  return cities.find((c) => norm(c.nameEn ?? '') === n || norm(c.name) === n || norm(c.displayName).startsWith(n))?.name ?? name
}

/** Lapland: reindeer are herded north of about 64° in Norway, Sweden and Finland (and in northern Russia). */
const REINDEER_COUNTRIES = new Set(['NO', 'SE', 'FI', 'RU'])
const reindeerAt = (c: CitySuggestion) => !!c.countryCode && REINDEER_COUNTRIES.has(c.countryCode) && c.latlng[0] >= 64
/** Far-north harbours where whale and sea-fishing trips go out in winter (Tromsø, Andenes, Skjervøy, Iceland). */
const WHALE_COUNTRIES = new Set(['NO', 'IS'])
const whaleHarbourAt = (c: CitySuggestion) => !!c.countryCode && WHALE_COUNTRIES.has(c.countryCode) && c.latlng[0] >= 64 && Math.abs(c.latlng[1]) < 30

/** Wishes the map can place: added to every base that can do them when the AI left them out. */
export function fillByData(wishes: NonNullable<Brief['experiences']>, cities: CitySuggestion[], covers: number[][]) {
  wishes.forEach((w, i) => {
    const can = w.kind === 'reindeer' ? reindeerAt : w.kind === 'whales' || w.kind === 'fishing' ? whaleHarbourAt : null
    if (!can) return
    // Data overrules the AI both ways: a capital does not "cover" reindeer.
    cities.forEach((c, k) => {
      covers[k] = can(c) ? [...new Set([...(covers[k] ?? []), i])] : (covers[k] ?? []).filter((x) => x !== i)
    })
  })
}

const WHY_NOT: Record<string, { zh: string; en: string }> = {
  reindeer: { zh: '路线上的城市都在驯鹿放牧区（拉普兰，约北纬 64° 以北）以南：想看驯鹿要加一个拉普兰的城市，如罗瓦涅米。', en: 'All the cities on the route are south of the reindeer areas (Lapland, north of about 64°): add a Lapland town such as Rovaniemi.' },
  whales: { zh: '路线上没有冬季出海观鲸的北部港口：要加特罗姆瑟这类挪威北部海港。', en: 'No far-north harbour with winter whale trips on the route: add one such as Tromsø.' },
  fishing: { zh: '路线上没有可以出海海钓的北部港口：要加特罗姆瑟这类海港。', en: 'No harbour for sea fishing on the route: add one such as Tromsø.' },
}

/** Why a wish cannot be done on this trip, from the data. */
export function whyNot(w: { need: string; kind: string }, cities: CitySuggestion[], dates: string[], lang: Lang): string {
  if (w.kind === 'christmas' && !dates.some((d) => d.endsWith('-12-24') || d.endsWith('-12-25')))
    return lang === 'zh' ? '这次的日期不包含 12 月 24–25 日。' : 'The trip does not include 24–25 December.'
  if (WHY_NOT[w.kind]) return WHY_NOT[w.kind]![lang]
  const names = cities.map((c) => c.name).join(lang === 'zh' ? '、' : ', ')
  return lang === 'zh' ? `路线上的城市（${names}）都做不到这项：可以说说要不要加一个城市。` : `None of the cities on the route (${names}) can do this: say if you want to add one.`
}

/** The base's sentence, unless it names a wish the base does not cover (then a plain list of what it does). */
export function consistentWhy(why: string, covers: number[], wishes: NonNullable<Brief['experiences']>, lang: Lang): string {
  const mentionsOther = wishes.some((w, i) => !covers.includes(i) && w.need.length >= 2 && why.includes(w.need))
  if (why && !mentionsOther) return why
  const list = covers.map((i) => wishes[i]?.need).filter(Boolean)
  if (!list.length) return lang === 'zh' ? '中转、过夜。' : 'A stop on the way.'
  return lang === 'zh' ? `这里安排：${list.join('、')}。` : `Done here: ${list.join(', ')}.`
}

/** Words that mean meat or fish in a dish name (Chinese, English, romanised Japanese / Korean / Malay). */
const MEAT = /肉|鸡|烤鸭|鸭肉|牛|猪|豬|羊|鱼|魚|虾|蝦|蟹|贝|貝|蚝|蠔|鱿|魷|章鱼|乌贼|鳗|鰻|寿司|壽司|刺身|生鱼|拉面|拉麵|串炸|串烧|烤串|叉烧|海鲜|海鮮|鲍|鮑|蛤|培根|火腿|香肠|丸子|饺|叻沙|沙爹|肉骨茶|beef|pork|chicken|duck|lamb|mutton|fish|prawn|shrimp|crab|squid|octopus|oyster|clam|seafood|sushi|sashimi|ramen|takoyaki|yakitori|kushikatsu|tonkatsu|karaage|unagi|katsu|bulgogi|galbi|samgyeopsal|satay|laksa|bak kut teh|char siu|ham|bacon|sausage|burger|kebab|gyro|meatball|dumpling/i
const PORK = /猪|豬|叉烧|培根|火腿|肉骨茶|pork|bacon|ham|char siu|bak kut teh|tonkatsu|samgyeopsal/i
const ANIMAL = /蛋|奶|芝士|奶酪|黄油|egg|milk|cheese|butter|cream|yogurt/i

/** Whether a dish fits the traveller's diet, judged by its name (a dish with meat or fish in it does not). */
export function fitsDiet(dish: string, diet: 'vegetarian' | 'vegan' | 'halal'): boolean {
  if (diet === 'halal') return !PORK.test(dish)
  if (/素|vegetarian|vegan|tofu|豆腐/i.test(dish) && !/肉|鱼|鸡|meat|fish|chicken/i.test(dish)) return diet === 'vegan' ? !ANIMAL.test(dish) : true
  if (MEAT.test(dish)) return false
  return diet === 'vegan' ? !ANIMAL.test(dish) : true
}

/** Dishes with meat or fish named in a sentence (place names like 鸭川 or 牛込 are not dishes). */
const MEAT_DISH = /寿司|壽司|刺身|生鱼片|拉面|拉麵|章鱼烧|串炸|串烧|烤串|烧鸟|烤肉|烤鸭|鳗鱼饭|海鲜|海鮮|叉烧|肉骨茶|沙爹|叻沙|牛肉|猪肉|鸡肉|炸鸡|猪排|鱼丸|肉包|sushi|sashimi|ramen|takoyaki|yakitori|kushikatsu|tonkatsu|karaage|unagi|seafood|bulgogi|satay|laksa|bak kut teh|char siu|steak|burger/i
export function namesMeatDish(sentence: string): boolean {
  return MEAT_DISH.test(sentence)
}

/** Dishes that usually contain an allergen (general knowledge, by name): never suggested to someone allergic. */
const ALLERGEN_DISHES: Record<string, RegExp> = {
  // Dishes usually made with peanuts (or peanut sauce / oil): a severe allergy rules them out.
  peanut: /花生|沙爹|沙嗲|satay|sate\b|泰式炒河粉|炒河粉|pad thai|青木瓜沙拉|木瓜沙拉|som ?tam|papaya salad|马沙文|massaman|宫保|kung pao|担担|dan ?dan|酸辣粉|凉面|麻酱|gado|罗惹|rojak|kacang|nasi lemak|椰浆饭|mee rebus|mee siam|叻沙|laksa|越南春卷|goi cuon|summer roll|spring roll|春卷|河粉沙拉|yum|larb|拉布|泰式沙拉|thai salad|汤圆|麻糬|mochi|花生汤|ais kacang|cendol|煎蕊|apam balik|曼煎粿|peanut|groundnut/i,
  'tree nut': /坚果|腰果|杏仁|核桃|cashew|almond|walnut|pesto|baklava|marzipan|nut/i,
  shellfish: /虾|蝦|蟹|贝|貝|蚝|蠔|蛤|海鲜|海鮮|冬阴功|tom yum|叻沙|laksa|炒粿条|char kway teow|prawn|shrimp|crab|oyster|clam|mussel|lobster|seafood|paella|ebi/i,
  fish: /鱼|魚|寿司|壽司|刺身|鳗|鰻|fish|sushi|sashimi|unagi|ceviche|bacalhau/i,
  gluten: /面|麵|拉面|乌冬|饺|包子|饼|bread|noodle|ramen|udon|soba|pasta|pizza|dumpling|bun\b|pie\b|croissant|tempura|okonomiyaki|takoyaki|roti/i,
  egg: /蛋|egg|omelet|tamago|carbonara|custard|flan/i,
  milk: /奶|芝士|奶酪|cheese|milk|cream|butter|lassi|gelato|ice cream|冰淇淋|latte|teh tarik|拉茶/i,
  soy: /豆腐|豆浆|味噌|酱油|纳豆|tofu|soy|miso|natto|edamame|tempeh/i,
  sesame: /芝麻|sesame|tahini|hummus/i,
  // Not allergies, but foods they do not eat ("不吃牛肉"): dishes named for them.
  beef: /牛肉|牛腩|牛杂|牛雜|牛丸|牛排|牛河|牛骨|牛尾|牛筋|和牛|牛丼|beef|rendang|pho bo|phở bò|bulgogi|wagyu|sukiyaki|寿喜烧|gyudon|burger|steak/i,
  pork: /猪肉|猪脚|猪肠|猪杂|猪扒|猪骨|豬肉|叉烧|叉燒|烧肉|肉骨茶|bak kut teh|char siu|pork|bacon|ham\b|tonkatsu|豚骨|chashu|lechon|babi|sio bak|卤肉|滷肉/i,
}

/** Whether a dish (or a sentence naming dishes) is free of the traveller's allergens, judged by name. */
export function freeOfAllergens(text: string, allergies: string[] | undefined): boolean {
  return !(allergies ?? []).some((a) => ALLERGEN_DISHES[a]?.test(text))
}
