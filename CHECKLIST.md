# Travel Atlas — Development Checklist

Last updated: 2026-12-07 (accounts and shared trips)

Rule: **functionality first, visual refinement last.** A feature is ✅ only when it has been run and checked
(unit tests and/or in the browser). Features that already work are not reworked unless a bug is found.

Legend: ✅ done & tested · 🟡 implemented, not fully tested · 🟠 partially implemented · ⬜ not started · ⛔ blocked

---

## 0. Blockers / actions for the owner

- ⛔ `server/.env` does not exist → Wikimedia Commons rate-limits the server (HTTP 429); landmark matching is stalled at 29/250.
  Add `WIKIMEDIA_CONTACT=<your email>` and restart the backend.
- ⛔ Free API keys not configured yet (needed for P4–P7): `OPENTRIPMAP_API_KEY`, `GEOAPIFY_API_KEY`, `ORS_API_KEY` (see `server/.env.example`).
- ✅ Type check + build passed on the owner's machine (2026-11-30, before trips work). Re-run after each milestone.

## 1. Status of the whole application

### Foundation
- ✅ Vite + React + TypeScript project, Tailwind design tokens sampled from the original screenshots
- ✅ Layout: top bar with "更多" menu, mobile menu, footer, page header pattern, 404 page
- ✅ 中文 / EN switching; missing translation keys fail the TypeScript build
- ✅ Saved trips follow the switch: app-written titles (午餐 / Lunch, 住宿 / Stay), planner notes, Wikidata place names and generated trip names / destinations are shown in the chosen language; text the user typed stays as typed
- ✅ Backend: Hono + SQLite, versioned migrations (v1 full schema, v2 landmark profiles)
- ✅ Data-provider layer: cache, rate limiting, daily quota guard, retries, stale-cache fallback, duplicate-request merging (unit-tested)
- ✅ Provider status endpoint (`/api/system/providers`)

### World Explorer
- ✅ All 250 countries/territories (world-countries, ODbL), Chinese + English names
- ✅ Search by Chinese/English name, capital, ISO code; continent filter; "show more" paging; case- and accent-insensitive (Reykjavik = Reykjavík)
- ✅ "搜索城市和地区": any city, town, region or island worldwide via Nominatim (on Enter/button only — usage policy), offered automatically when no country matches
- ✅ Country page: key facts, Wikipedia introduction (Simplified Chinese, English fallback with notice), capital weather + 7-day forecast (Open-Meteo), most populous cities (Wikidata), sources and licences shown
- 🟡 Country → landmark mapping: 64 hand-checked countries + automatic ranking for the rest; **29/250 built** (stalled, see blockers); automatic picks not yet reviewed
- 🟡 City landmark photos: code done, none built yet (queued behind countries)
- 🟡 Landmark review panel on 数据与备份 page: written, not yet checked in the browser
- ✅ Popular-city cards open the city page
- ✅ Country page: top 24 attractions across the country + signature dishes (Wikidata P495), with credited photos; accommodation points to city pages (Geoapify)

### Country and city information
- ✅ City/region search (any place worldwide) — `/api/geo/cities?scope=all` (settlements + regions + islands, exact-name first), on the Explore page and in the planner
- 🟡 City/region page `/explore/place/:osmType/:osmId`: photo with credit, population/elevation/website (Wikidata), Wikipedia intro, weather, top 24 attractions + food places (Wikidata, ranked), "用 AI 规划这里" → AI chat pre-filled, 吃住玩 panel (Geoapify + AI picks). ⬜ Map, save place to trip
- ✅ Popular-city cards on country pages open the city page (`/explore/place/wikidata/:qid` → OSM relation via P402, else Nominatim match, else the Wikidata item)
- ⬜ Place detail view; save place to favourites / to a trip

### Real travel data integration
- ✅ Wikidata, Wikipedia, Wikimedia Commons, Open-Meteo, Nominatim, Frankfurter
- ✅ Geoapify Places (free key in server/.env): restaurants, cafés, stays, sights around any city — name, type, cuisine, stars, address, OSM opening hours (labelled "may have changed"), website, phone; chains ranked last; 3 credits per list, cached 14 days
- ✅ AI picks (Gemini free tier) on city pages: chooses only from the real Geoapify/Wikidata lists (ids validated server-side), one-line reasons + "must-try" dishes, all labelled as AI-written
- 🟠 Registered in provider layer but no adapter/endpoint yet: OpenTripMap, openrouteservice

### Search and filtering
- ✅ Country search + continent filter
- ⬜ City search, place category filters, trip search

### Itinerary creation and management (backbone for budget, map, planner, PDF)
- ✅ Trips API (create / read / update / delete) with validation; one day per date, max 90 days (7 unit tests)
- ✅ My trips list (cards per original design, phase derived from dates), grouped 进行中 / 即将出发 / 已结束, countdown on each card, totals (trips, countries, days, next departure), delete with confirmation
- ✅ New / edit trip form: country picker (all 250), city, auto destination name, dates, travellers, budget + currency (all ISO currencies), client + server validation
- ✅ Changing dates keeps activities; activities on removed days move to the last day (never deleted)
- ✅ Trip workspace: all 12 tabs built — 概览, 每日行程, 景点 / 美食 / 住宿 (real places + AI picks + add to a day; per-day areas for multi-city trips), 目的地指南, 交通 (Geoapify routing per leg; transit often unavailable outside big OSM-mapped cities → Google Maps link), 预算, 清单, 回忆, 笔记, 导出
- ✅ Activities: add, edit inline with autosave + save status, delete with confirmation, move up/down, move to another day; invalid drafts are never saved
- ✅ Day notes and trip notes with autosave
- ✅ Provenance badges on activities (user-entered vs verified source)

### Personal travel archive (Module 8) — ✅ done 2026-12-01, tested in the browser
- Memories page matching the design: choose trip, add memory (title, date, up to 6 photos per upload, journal, optional 1–5 star rating/review)
- Memory cards with cover photo; detail view: full text, photo grid, full-screen viewer (arrows / Esc), captions, add / delete photos, edit (incl. moving to another trip), delete with confirmation
- Photos stored on the server in UPLOAD_DIR; type checked from the file itself (JPEG/PNG/GIF/WebP only), 15 MB limit, size and EXIF "date taken" read; only registered photos are served; files removed when deleted; included in JSON backups
- Memories survive deleting their trip ("memories without a trip")
- Travel history tab: countries visited (from finished trips + added by hand), completed / upcoming trips with spending, memories, photos and links back to itinerary, totals (countries, trips, days, memories, photos)
- Trip workspace "Memories" tab with photo strip + link to the full page
- Server tests for image detection, photos, archive totals; 62/62
- Later polish: thumbnails for very large photos (needs an image library such as sharp)

### Travel budget (Module 6) — ✅ done 2026-12-01, tested in the browser
- Budget page (choose trip) + compact budget tab in the trip workspace, matching the designs
- Add / edit / delete expenses: name, 7 categories, payer, planned, actual, currency, date, shared, notes; validation
- Planned total, actual spending, remaining budget (trip budget − actual), expected final cost, per person, per day
- Category share donut (fixed, validated colours + labelled legend), planned vs actual table, daily spending, payer totals, shared-cost split
- Expense history with category filter
- Currency conversion with Frankfurter v2: foreign expenses converted at the rate of their date (rate + date stored and shown), live preview before saving, re-convert when the trip currency changes or a lookup failed; stand-alone converter with optional historical date
- Server tests for totals, conversions, stale rates and validation

### Travel checklist — ✅ done 2026-12-01, tested in the browser
- Checklist page (choose trip) + checklist tab in the trip workspace, matching the designs
- Progress bar, add / tick / edit / reorder / delete items, 8 categories, assignee, show all / open / done, category filter
- "Add common items" starter list (app-written generic tasks, no duplicates when pressed twice)

### Intelligent itinerary planning (rule-based, no paid AI)
- ✅ Done 2026-12-01 — tested in the browser (Kyoto, George Town, Malacca; zh + en)
  - Guided step-by-step mode (fixed questions, labelled "not AI") and structured form; validation
  - Destination: city search (Nominatim, on submit only) or popular cities by country (Wikidata)
  - Real places from Wikidata around the city, 70+ verified place types → 9 interest categories; keywords boost matching places
  - Days grouped by location (capacity k-means), short route order (nearest neighbour + 2-opt), short days topped up with nearby places
  - Pace rules (places/day, start, latest finish), lunch / dinner / rest breaks, fixed buffer labelled "not a travel time"
  - Open-Meteo forecast for the dates: rainy days get the most indoor group; outside the 16-day range → explicit notice, no guessing
  - Meal suggestions = real food places from Wikidata near the previous stop (local food places preferred over chain branches)
  - Edit: reorder, move between days, remove, add from "other places", regenerate one day; times re-computed
  - Save as trip (activities with estimated duration / unavailable cost / Wikidata source / photo credit); delete plan
  - Budget split per day / per person; ticket, meal and transport costs shown as unavailable (no source)
  - Plans included in JSON backup; server tests 45/45
  - Engine behind a `PlanningEngine` interface so an optional AI engine can be added later
  - Known limits: opening hours unavailable (no free source yet); ✅ meal suggestions use Geoapify/OSM restaurants searched around each day's stops, skipping places closed at that time (OSM opening_hours reader; unknown hours allowed but ranked lower; chains last)
- ✅ AI chat planner (added 2026-12-01 at the owner's request) — tested live with Gemini free tier (Penang, Japan → Sapporo, follow-up edit)
  - Free AI only: Google Gemini free tier (default, `GEMINI_API_KEY`), Groq free plan, or local Ollama (`AI_PROVIDER=ollama`); key only in server/.env
  - Starts from a country or a city; understands days / people / budget / wishes (特色, 冷门, 凉快, 美食…) into a trip brief
  - Country → city suggestions ranked with real past-years weather for the trip dates (Open-Meteo ERA5) + population (Wikidata); AI writes reasons
  - Plans are built by the rule engine from real Wikidata places (AI may only pick from the real candidate list); multi-city trips split days per city
  - Change by chat: re-plan a day with new wishes, remove a place, re-plan; or open the plan page to edit by hand
  - Strict response schemas, fallback to other free models when one is overloaded (503/timeout), clear busy / missing-key messages with technical details
  - Conversations stored and included in backups; server tests 53/53
  - Known limits: free models are sometimes overloaded (wait a minute); meal data is thin until Geoapify is added- ⬜ Planner form (destination, dates, travellers, budget, currency, preferences, pace)
- ⬜ Real places → daily clusters → ordered days with meal breaks; opening hours / weather when available; regenerate one day

### Interactive maps
- ⬜ Leaflet + OpenStreetMap maps (city, trip day, all trip places), category markers
- ⬜ Real routes and distances (openrouteservice); never straight-line presented as road distance

### Travel budget management
- ✅ Done 2026-12-01 (see Budget and Checklist sections above)

### PDF travel guide
- ✅ Designed handbook `/trips/:id/handbook` → Save as PDF: full-bleed cover photo (city's landmark from Wikidata, credited), overview page with whole-trip map, one page per day (big day number, route map with numbered stops via Geoapify Static Maps — cached on disk, key stays on server — timeline with photos, opening-hours tags), budget bars + checklist page, sources & photo credits page; repeated disclaimers stated once. + .ics export. ✅ page numbers (Chrome 131+), ✅ 出行须知 page (emergency numbers, money + rate, plugs, driving side, local time, measured climate of the trip months, tips), ✅ per-day 16-day forecast (each day's own location), ✅ print in 中文 or English (`?lang=`), ✅ `/handbook` hub listing every trip's handbook

### Data persistence
- ✅ SQLite database survives restarts (server/data)
- ✅ Trips, days, activities and notes persist in SQLite (survive refresh and server restart)

### Backup and restore
- ✅ JSON export of all user data in one file (photos embedded as base64; caches left out because they rebuild) — tested
- ✅ Import with preview (counts in file / here now / same IDs), merge or replace, confirmation dialog — tested in the browser
- ✅ Restore runs in one transaction; broken files (wrong format, bad JSON, rows pointing to missing records) are rejected and nothing changes — tested
- ✅ Automatic database snapshot before every restore, plus one daily (last 7 kept) in server/data/backups — tested
- ✅ Server tests: 30/30 (round trip, merge, invalid files, rollback)

### Personal travel archive
- ⬜ Memories with photo upload, journal, ratings; completed trips; countries visited

### Accounts — 🟡 built 2026-12-07; the owner signed up in the browser
- 🟡 Sign up / sign in / sign out / reset password (link printed in the server terminal — no e-mail) / change password; scrypt passwords, httpOnly SameSite=Lax session cookie (30 days, only a hash stored), sign-in rate limit, requests from other websites refused (Origin check)
- ✅ The first account is the administrator and takes over every trip, plan, conversation and memory saved before accounts (and countries visited)
- 🟡 Everything except the welcome page and the sign-in pages needs an account; trips, plans, conversations, memories / photos and the archive belong to one person; backups and landmark tools are administrator-only
- 🟡 Shared trips with invite links (no e-mail) — owner / editor / viewer; e-mail invitations dropped at the owner's request
---

## 2. Priority order for the remaining work

1. **Stabilise** — owner adds `.env` contact + keys; fix anything `typecheck` / `build` reports.
2. ✅ **Trips core** — done 2026-11-30.
3. ✅ **Backup & restore** — done 2026-11-30.
4. ✅ **City search, city page and real places** — done 2026-12-01 (Wikidata + Geoapify instead of OpenTripMap).
5. ✅ **Interactive maps** — done 2026-12-03 (Leaflet + Geoapify tiles, routed travel times).
6. ✅ **Budget + checklist** — done 2026-12-01.
7. ✅ **Intelligent planner** — done 2026-12-01 (done before 4–5 at the owner's request).
8. ✅ **PDF handbook** — done 2026-12-03 (hub, essentials page, forecast, page numbers, zh/en).
8b. ✅ **Destination guides** — done 2026-12-03.
9. ✅ **Travel archive** — done 2026-12-01.
10. 🟡 **Login** — built 2026-12-07 (collaboration by e-mail dropped).
11. ✅ **Real-world constraints for the planner** — built 2026-12-09 (agreed 2026-12-08 from the owner's Tokyo 7 + Seoul 3 test and three outside reviews). Engine version 2.
    - **A. Ask first** — the assistant asks once (with anything else missing) where they fly from, landing / departure times and pace, and never blocks on them; "不想去 X" goes to a kept avoid list (`avoidPlaces`, matched by Wikidata ID or name). The plan summary says why days are short.
    - **B. What is picked** — more closure markers (P3999 closure date; P5817 permanently / temporarily closed, closed to the public, abandoned, under (re)construction, decommissioned …); English Wikipedia "Defunct … / … disestablishments / closed in YYYY" categories drop places Wikidata still lists (Tokyo One Piece Tower) while "destroyed in WWII" does not (rebuilt temples stay). Theatres / concert halls are not sights unless the traveller asks for a show. Theme parks get a whole day each, 1 per city of 4+ sightseeing days (2 if they like parks), never on short days; a resort umbrella item next to its parks is dropped. National parks / mountains / hikes take most of a day, at most one per 3 days unless they like nature, never on short days, and start the day. Markets, shōtengai, Chinatowns and well-known neighbourhoods (Bukchon, Harajuku, Akihabara; plain wards / dong only when very famous) are searched. The "fill a 2-hour gap with up to two more places" rule is gone (only a day with < 2 places is topped up). Why 景福宫 was missing: it was found and ranked 2nd in Seoul, then lost to the short travel day / trimming — now the best-known places of a city are moved to another day instead of being dropped.
    - **C. Days** — first / last day of the whole trip: with times, sights start 2 h after landing and stop 3.5 h before the flight home; without, half days (from 14:00 / until 12:30) unless "full" (planner forms have the two optional times and a "whole days" box). A flight between cities is a travel day (08:30 + 6 h + 1 h per 800 km) with one or two easy places near the centre. 3–4 places a day; every third sightseeing day in a city has a free afternoon from 16:00. Hot days (forecast ≥ 31 °C, or a usual high ≥ 30 °C for the dates from recent years) keep outdoor places to morning / evening. Sight opening hours from OpenStreetMap (Geoapify sights, matched by wikidata tag or name) are respected; without them museums, galleries, zoos, aquariums, palaces, castles and gardens end by 17:00. Cities with 60+ notable places suggest metro / bus for legs over 1.5 km.
    - **D. Data and output** — impossible hours ("15:00-13:00") are dropped as unknown (server) and shown as "记录有误" (old saved data); a place visited is never also a meal; a market at lunchtime is lunch; a meal without data says "choose yourself" in the handbook too. The handbook's print button waits for every query and every image (maps); essentials say "加载中…" / "暂时取不到" instead of "数据源未记录" while loading or failing. Budget page and handbook show "预算还没核算" with the cost categories that have no amount (no prices are ever invented).
    - Correction: 太阳剧团东京剧场 (Q5229878) is today the Maihama Amphitheater, an active hall — the Cirque show ended in 2011 and the Chinese label is outdated; it is now excluded as a theatre, not as closed. 帝国剧场 (closed for rebuilding since 2025-02-28) has no closure marker anywhere machine-readable; it is excluded as a theatre.
    - Not done: grouping days by theme (only by area); flight prices / hotel prices (no free source).
    - After the first live run: whole wards (Toshima, population ≥ 10,000) are no longer "districts"; districts and shopping streets go late in the day; variety counts museum / worship / garden / palace / shopping families (six museums of different kinds are six museums); a meal on a day without visits is found near the city centre; OSM names with ";" keep the first spelling; a departure day with a late flight can hold a third place; the assistant asks once (fixed text, not left to the model) about origin, flight times, pace and places to skip before the first plan, then plans even without answers.
    - **Checked live 2026-12-09** (temporary account, deleted afterwards): "Tokyo 7 + Seoul 3, from 2027-07-15, 2 people, RM 6,000 each, from Kuala Lumpur, land 07:30, fly home 21:00, moderate, not Yasukuni". Day 1 starts 09:30 after the arrival row; the Seoul flight day runs 08:30–15:57 with one place (Myeongdong Cathedral) and dinner; the last day stops for the airport at 17:30; Disneyland has day 4 to itself; a free afternoon on day 5; no Imperial Theatre, Takarazuka, Kabuki-za, One Piece Tower, Cirque theatre, Disney Resort duplicate, Yasukuni, Bukhansan or Lotte World; Gyeongbokgung and Changdeokgung included; museums end by 17:00; metro / bus legs; budget 12,000 for two. Handbook: Japan and Korea essentials pages with real data, print button waits until data and all 46 images are in, "预算还没核算" shown.
    - Still open: restaurant names in Japanese / Korean / English on Chinese trips when no Chinese name exists; plan page cards show "开放时间：不可用" for sights even when OSM hours were used for planning (the saved trip notes have them); trips saved before today keep their old text.

12. ✅ **Seasons, reachability, holidays and a before-you-go check** — built 2026-12-10 from the owner's Finland + Norway test (Helsinki 2, Rovaniemi 4, Saariselkä 2, Tromsø 4, Oslo 2 from 2027-12-20) and an outside review of its handbook (6.3 / 10).
    - **A. Season** — a city is "cold" when the forecast highs (or, beyond the forecast, the usual highs for the dates from recent years) average below 5 °C, and "dark" on polar night or under 4 h of daylight on most days. Cold: no beaches / swimming places / water parks; lakes only when very well known and not cold / dark. Dark: no mountains, national parks, reserves, trails, waterfalls or day outings (lit town places stay). OSM hours with months or dates ("Aug 31-Sep 13 Sa 13:00-21:00") count: outside them the place is closed (Linnanmäki in December), and "PH off" places are not used on public holidays.
    - **B. Reachability** — sights only within 25 km of the city centre (50 km for places the assistant picked); after real routes are known, a stop more than 75 min from the previous one is taken out of an automatic plan (warning "太远，已拿掉").
    - **C. Long transfers** — over 400 km by road between two cities: "flight, night train or long-distance bus — compare before booking" (drive time kept for reference), always a travel day. In a cold / dark season a drive of 2 h or more is a travel day, and drives say winter tyres / daylight or bus / train.
    - **D. Public holidays** — Nager.Date (free, no key, cached 30 days): national public holidays per country and year. The day says so (plan page chip, saved trip day note); restaurants with "PH off" are not suggested.
    - **E. Climate note** — first day in each city: lows / highs / share of wet days on these dates in the last three years (Open-Meteo ERA5 observations, not a forecast).
    - **F. Small fixes** — a theme park day starts at 9:00 and lasts at most 8 h; places with fewer than 3 Wikipedia language versions (and not WHS / picked) are not used to fill days — a day left with one place becomes free time; city names on Chinese trips come from Wikidata ("赫尔辛基", not "Helsinki"); theme / water parks are matched to OSM for their hours.
    - **G. Before-you-go check** — after planning, a list of 不通过 / 待核实 items with the day: places closed at the planned time (after edits), long transfers to book, winter drives, seasonal places whose winter opening is unknown, outdoor places on polar-night days, holidays (with that day's places), provisional flight times, cities without sights, and museums etc. without opening hours. Shown on the plan page and as a handbook page right after 行程一览 (trips made by the planner; computed from the plan, so later edits to the trip are not re-checked — the page says so).
    - Tests: server +11 (Rovaniemi winter, summer comparison, long transfer, holidays, notes kept when days are re-timed), Tokyo summer tests unchanged.
    - Also fixed while checking live: the climate note was lost when days were re-timed with real routes; Oslo was planned around the municipality's map point 6 km north in the forest (Grefsen / Bakkehaugen churches) — a city now uses Wikidata's recorded centre when the map point is 2–40 km away; cities with no Chinese label on the map's item ("Oslo Municipality") get their Chinese name from the city lookup.
    - **Checked live 2026-12-10** (temporary account, deleted afterwards), same request as the reviewed PDF: every city name in Chinese (赫尔辛基 / 罗瓦涅米 / 萨里塞尔凯丘陵 / 特罗姆瑟 / 奥斯陆); no lakes, fells, national parks, Linnanmäki or far places; no 268-min taxi leg; Helsinki → Rovaniemi (830 km) and Saariselkä → Tromsø (660 km) are travel days saying "compare flight / night train / bus, winter driving not advised"; Rovaniemi → Saariselkä (258 km) has the winter-roads note; 24–26 Dec and 1 Jan marked as holidays; Oslo days at Bjørvika and the Nobel Peace Center; climate note on each city's first day; handbook page "出发前检查清单" right after 行程一览 with 12 待核实 items.
    - Still open: on Christmas Day the plan can still hold museums (flagged 待核实, not moved to another day); a city with very few sights in the polar night leaves an empty day (Saariselkä day 2, "few places"); English place names on Chinese trips when no Chinese name exists.
13. ⬜ **Plan around the traveller's must-do experiences** — proposed 2026-12-10 after an outside review of the Finland + Norway handbook (5 / 10: Christmas markets, reindeer, skiing, aurora (top priority), whale watching and sea fishing were all missing). Waiting for the owner's go. Proposal: the assistant keeps a list of must-do experiences; days per city follow them when the traveller did not fix the days; activity slots (type, rough length, time of day, "book locally — operator and price not checked") instead of invented operators; several aurora evenings in every dark, far-north city, with a "tonight: chase the aurora" switch using free forecasts (NOAA SWPC Kp, Open-Meteo cloud cover) — no push alerts, nothing guaranteed; rail / night-train options from Transitous for long transfers; open-jaw ticket hint (KUL→HEL, OSL→KUL); budget lines per experience left blank ("needs a quote"); the check lists must-dos that were not planned or are out of season. Re-test with the owner's original request (Finland 7 + Norway 7, back through Rovaniemi).
14. ✅ **Handbook: how to get from one place to the next** — owner's request 2026-12-16 (on the Tokyo + Seoul handbook, 2026-07-17 → 07-25): "we only read the handbook on the trip; we should not have to open the website to look things up". Built 2026-12-17.
    - Today each leg only says "地铁 / 公交约 30 分钟前往" or "步行约 13 分钟前往": no distance, no line or station, and the first place of a day has no leg from the hotel.
    - Wanted: for every leg the distance (km), the recommended way (walk / metro / bus / taxi) with the reason, and the time; for public transport which line(s), where to get on and off, changes and the walk to and from the station — from real route data (Transitous / Geoapify), never made up; marked as "by today's timetable" when the trip is far ahead.
    - Seen in the same PDF, also to fix: the check page text runs off the right edge of the page (cut off, not wrapped); Tokyo Skytree's Wikidata Chinese description says "位于日本广岛墨田区" (wrong — Sumida is in Tokyo; the description comes from Wikidata as is); a stop starts at an odd time (15:01).
    - **Done:** every day page of the handbook prints, above each place, how to get there from the one before: the recommended way (walk / public transport / taxi) with the reason, the walking distance and time, and for public transport every step — walk to which stop, which line (operator's name, line code and colour) towards where, how many stops, where to get off, changes (in the station or a short walk), and the walk to the place. Plus the way from last night's stay and back to tonight's, when the trip has a stay with a location (otherwise the page says so). `GET /api/trips/:id/days/:dayId/directions`, computed from the saved trip, so edits are followed.
    - Data: Transitous (open timetables + OpenStreetMap, free; walking by the street network from the same answer), Geoapify road route only for taxi legs. Timetable of the same weekday next week at the planned time (2027 timetables do not exist yet — the page says which date was used); cached a week. Walk when ≤ 15 min, or ≤ 30 min and riding saves under 5 min; otherwise public transport; taxi when neither. When public transport could not be looked up, the leg says so (not "there is none") and walking is marked as estimated. Station names are printed as the timetable has them (Tokyo: Japanese + English; Seoul buses: Korean only).
    - Fixes found while checking live: some metro lines are filed as "rail" (Hibiya Line) — shown as metro from the line name; Korea's KTDB feed files Seoul city buses as trams — shown as buses; a change inside a station shows "在站内换乘" instead of "walk 0 m".
    - Also: stops now start on the 5 minutes (no 15:01); printed content pages are fixed at 186 mm (A4 minus 12 mm margins) so Chrome can no longer cut off their right side — not yet confirmed on the owner's Chrome 158. The Skytree description is Wikidata's own text and was left as is.
    - Tests: server +12 (directions, day legs, stays, transfers, timetable day, Seoul buses, rounding).

15. ✅ **Kyoto test, seven problems** — owner's report 2026-12-18.
    - **Slow weather / climate:** the weather and climate lookups now answer within about 6 s; when Open-Meteo is slow the page is told "still looking" and asks again (up to ~40 s) while the lookup finishes and is cached, then shows "unavailable" instead of spinning. Forecast calls time out after 8 s (a cached copy is used then); the three-year climate archive may take up to 60 s the first time and is kept 30 days. The local clock no longer waits for the climate: new `GET /api/timezone` (Open-Meteo, kept 90 days).
    - **AI summary vs flight times:** the summary is told exactly which flight times are known; if it still asks for times that were given, it is asked to rewrite once, then the plain summary is used.
    - **Short hops:** a leg of up to ~2 km on foot (straight line × 1.3, about 27 min) is a walk even when the car route is much longer (知恩院 → 高台寺: 0.5 km apart); live check: 先斗町 1.3 km away was "transit 19 min" with the old 1.5 km limit.
    - **Arrival / departure times:** day 1 reads "12:00 航班落地，前往京都市" with "约 14:00 到住处后才开始安排"; the last day shows the time to leave the city (16:30) with "航班 20:00 起飞" in the note — the plan page showed the flight time as the leaving time.
    - **Check list:** every planned place without recorded opening hours is listed (temples and shrines too), except districts, squares, streets, bridges, parks, viewpoints, monuments and nature.
    - **"人少一点":** recognised from the traveller's words even when the AI leaves it out; on such trips fame stops helping past ~12 Wikipedia language versions and then counts against a place; days with a very famous place (over 40) get the note "开门时就到，或傍晚再去".
    - **119 in Japan:** Wikidata lists it only as the fire department; "救护车" is added from JNTO ("Fire/Ambulance 119", https://www.japan.travel/en/plan/hotline/), shown as "部分用途补充自 JNTO". Checked China, South Korea, Taiwan, Thailand, Singapore, Malaysia, Indonesia on Wikidata: no other such gap found (Taiwan and Indonesia list numbers without uses).
    - Tests: server +5 (`kyoto.test.ts`) and the essentials test.

---

## 3. Final polishing stage (do NOT work on these before the features above are done)

- ⏸ **Image presentation** (owner not satisfied). Current state kept as-is: adaptive frame + blurred backdrop on country hero,
  smart fill on cards, full-image viewer. Known complaints: landmark photos cropped/blurry/incomplete on detail pages.
  Revisit the whole approach (hero/card layout, resolution choice) together with the owner. Test bench: `/dev/images` (dev only).
- ⏸ Visual review of all 250 country landmark photos; move weak automatic picks (e.g. Andorra, Angola) to the hand-checked list.
- ⏸ Home page hero photo choice.
- ⏸ Remove Vite template leftovers (`web/src/App.tsx`, `App.css`, `index.css`, `assets/`).
- ⏸ Responsive / accessibility pass across all pages (e.g. plan header buttons overflow by a few px at ~300 px width).
- ⏸ Server validation messages are English only; localise error codes in the UI.
- ⏸ Drag-and-drop reordering of activities (up/down + move-to-day work today).

---

## Change log

- 2026-12-18 — Kyoto report: weather / climate answer quickly or say "still looking" (no endless loading), separate time zone for the local clock; summary never asks for flight times already given; ≤ 2 km on foot is a walk; arrival / departure rows show landing and leaving times correctly; check lists all places without hours; "fewer crowds" detected and followed; Japan 119 = fire + ambulance (JNTO). Server tests 141 (http excluded).

- 2026-12-17 — Handbook directions: for every leg the recommended way (walk / public transport / taxi), distance, time and, for public transport, line, direction, stops and changes (Transitous, free); from / back to the stay when the trip has one. Stops start on the 5 minutes. Printed pages fixed at the A4 printable width. Server tests 136 (http excluded).

- 2026-12-10 — Planner, from the Finland + Norway review: seasons (cold / polar night: no lakes, beaches, mountains, national parks or summer-only parks; OSM month / date hours and "PH off" respected), reachability (25 km from the centre; > 75 min routed legs dropped), long transfers (> 400 km: flight / night train / bus to compare; winter drive text), public holidays (Nager.Date, new free provider), per-city climate note, theme park day 9:00 + ≤ 8 h, no filler places, Chinese city names, and a "出发前检查清单" (plan page + handbook page after the overview; `GET /api/trips/:id/checks`). Server tests 123 (http excluded).

- 2026-12-09 — From two more outside reviews of the new Tokyo + Seoul PDF. (1) "1,000,000 KRW ≈ 0 MYR": the rate line scaled the converted amount, which the server rounds to cents (1 KRW → 0.00 MYR); it now scales the exact rate, and a missing / zero / non-number rate shows "unavailable", never 0 (guide card and handbook). (2) The saved trip's note no longer says "rule engine, not AI" for assistant plans: it says the AI assistant chose cities, days and priorities and the rule engine picked real places and worked out times; and that OSM hours are community data, not confirmed. (3) Arrival / departure without flight times are marked "暂定：等确认航班时间" (plan page badge, saved trip titles). Suggested next (not built): a per-fact trust level (verified / community / estimated / unavailable) with source and date; per-day maps in the handbook instead of one dotted overview; lighter Seoul days when markets and districts stack up.

- 2026-12-09 — Owner ran the checks on the PC: server `npm test` 123 / 123 pass (the HTTP tests ran for the first time: fixed the web-folder check when no folder is set, the origin check when a client sends no Host header, and a trailing "/" in APP_URL); web `npm run typecheck` clean (two unused names removed).

- 2026-12-08 — AI assistant, trips across borders ("东京 7 天，顺便首尔 2-3 天" dropped Seoul). Each city in the brief now carries its own country and number of days (older conversations with plain names still load); Seoul is looked up in Korea, not Japan. The days asked for each city are kept (Tokyo 7 + Seoul 3 → a 10-day trip; leftover days shared out, every city at least one day); the plan title lists both countries. A city the traveller named is never dropped by the model's pick for a turn. Budget "一个人 6000" is stored as per person and planned as 12 000 for two (the AI no longer does the sum itself). When planning or a change fails, only the app's own message is shown — no more "正在为您生成…" above "没有找到「Seoul」". Prompt: never claim the app plans one country only. Server tests +2.
- 2026-12-08 — Saved trips across borders. Migration 9: `trips.other_countries` (further countries in visiting order; trips saved earlier from multi-city plans get theirs from the plan). API trips carry `countryCodes` (main first); the trip form has "还会去的国家" to add / remove countries. Every country counts in "去过的国家" and the trips summary; trip cards and archive rows show each flag; the trip heading lists the countries; 目的地指南 has a country switch (other countries use their capital's climate); the handbook has one 出行须知 page per country; the guides page has a card per country; city names are translated against all the trip's countries; a trip across borders always gets passport / visa items. Planner limits raised: 20 cities and 60 days per plan (was 6 and 30), cities looked up three at a time, and a busy AI service no longer loses a finished plan (plain summary instead). Server tests +1.

- 2026-12-07 — Shared trips back, with invite links instead of e-mail (migration 8: link_token + uses on trip_invites). Owner makes a "can edit" or "can view" link (14 days, works for several people, can be renewed or turned off), copy / WhatsApp / system share; the invite page works before signing in, signing up from it needs no sign-up code and joins the trip. Members list, change roles, remove, leave; read-only workspace / budget / checklist for viewers; shared badge on trip cards.

- 2026-12-07 — Ready to put online for free (no credit card): the server now also serves the built web app (one program, one port 8787), basic security headers, optional SIGNUP_CODE for sign-up, `start-travel-atlas.bat` (build → ngrok tunnel → server with auto-restart), README section "放到网上" (ngrok free account with a fixed dev domain). Hosting options checked: Cloudflare Pages / Vercel / Netlify host only static pages; Render free loses the database; Cloudflare Workers free has a 10 ms CPU and 50 sub-request limit; Oracle / Fly need a card.

- 2026-12-07 — Second QA round (as a new user, zh / en, desktop / phone). Photos: every place / dish / city / country without its own photo now gets a real Commons photo (depicts → Commons category → file name → taken nearby, labelled "约 N 米外拍摄"); 241 → 250 countries pending rebuild of the last 9 territories; portrait landmark photos rebuilt once for landscape ones. Planner: start date never guessed (asks when the traveller gave none), empty afternoons filled with up to two extra nearby places, churches / mosques / temple halls count as indoor on rainy days, duplicate Wikidata items for one building merged, chain outlets (McDonald's, Starbucks …) left out of food. Text: descriptions and cuisine tags only in the page's language, English plurals ("1 person"), clearer "步行前往 · 停留 45 分钟", localized delete prompts, consistent date ranges. Phone: itinerary buttons on their own row, plan photos visible. Accounts: delete account (password, removes own trips / plans / memories / photos; administrator role passes on); 数据与备份 link hidden for non-administrators.

- 2026-12-07 — E-mail invitations removed at the owner's request: no share dialog, invitation page, SMTP settings or e-mail sending; password reset links are printed in the server terminal. Fixed sign-up being refused through the Vite dev proxy (Host vs Origin).
- 2026-12-07 — Accounts and shared trips. Migration 7: users, sessions, trip_members, trip_invites, password_resets, owners on plans / conversations / memories. Sign-up / sign-in / reset / account pages, user menu, welcome page when signed out, sign-in wall on every other page and API. Trip "共享" dialog: invite by e-mail as editor or viewer, pending invitations (re-send / withdraw), change roles, remove people, leave. Read-only workspace, budget and checklist for viewers; shared badge on trip cards; 数据与备份 for the administrator only. Restoring a backup gives ownerless rows to the administrator. `.env.example`: APP_URL, SIGNUP (open / invite), SMTP_*. Server tests +18 (accounts, invitations, roles, archive scoping, SMTP message, HTTP layer).

- 2026-12-04 — Card photos: landmark photos are chosen to fit the 16:9 card — the landmark's own photo when it already fits, else the best landscape JPEG of the same landmark on Commons ("depicts" = the item; titles naming it and Quality Images first; interiors, details, wildlife, people, banknotes, maps and artworks pushed down or excluded), else the next landmark. Rebuilt 110 countries: 209 of 227 with a photo now fit (was 117). Curated NL (Kinderdijk windmills), VI (Trunk Bay), SB (Marovo Lagoon), PR (El Morro). A rebuild that fails now keeps the previous photo. Food: products are no longer "dishes" (anything with a manufacturer / owner / brand, or typed brand / product / company) and logo / packaging photos are dropped — the UAE's only Wikidata "dish" was a bottled-water brand, so it now shows that none are recorded. Pinterest not used: no free API for this, mostly unlicensed reposts.
- 2026-12-03 — QA pass and fixes. Batch 1: planner meal / break placeholders are labelled "规划生成" (migration 6 fixes saved ones), place chips read "来源：Wikidata"; country names corrected (多米尼克 vs 多米尼加, 法属 / 荷属圣马丁, no Traditional characters — test added); landmark names looked up fresh as Simplified Chinese (or English, incl. Wikidata "mul" labels) so no Traditional names show; hotel / gulf / sea / trail landmarks denied and MO, EE, LU, SI, JE curated. Batch 2: multi-city plans open each new city with the real drive (Geoapify route, e.g. Reykjavík → Höfn 5 h 8 min, 444 km) or a half-day flight; sunrise / sunset from the NOAA equations — parks, nature and ruins only in daylight, churches / museums before sunrise and after sunset; small towns search 50 km when sparse; empty-city days explained; saved trips show sunrise / sunset per day, warn on out-of-order / overlapping / untimed / dark outdoor stops and offer "按当前顺序重排时间"; places added from Sights / Food get a time before dinner. AI summary must say the budget was not checked (no prices). Batch 3: real-date / real-time validation on the API; overview shows spent / remaining; readable date ranges; home shows the next trip and no unbuilt collaboration claim; trip names translated in memories / pickers; checklist starter items follow the language and skip passport / visa / adapter for domestic trips; Thai-script restaurant names use OSM's English name; recent plans fold repeats and past dates. Server tests +7 (daylight, transfers, Simplified country names).
- 2026-12-03 — Destination guides: `/guides` (your upcoming destinations by city + months, country search, any city via Nominatim) and `/guides/:code?place&lat&lng&months` — essentials from Wikidata (emergency numbers with their use, plug types by IEC letter, voltage/Hz, driving side with historical statements dropped, calling code), currency + Frankfurter rate, local time from Open-Meteo's IANA zone; "when to go" chart from 3 years of ERA5 daily observations (high/low, rainy days, daylight per month); tips derived only from those numbers, one-click into a trip checklist; city guides; intro, sights, dishes, weather, your trips. Trip 目的地指南 tab uses the same sections. Endpoints `/api/countries/:code/essentials`, `/api/climate`, `/api/weather?days=`. Tested IS / MY / JP / IE / US / TH, desktop + 375 px; server tests +3.
- 2026-12-03 — Handbook: `/handbook` hub, 出行须知 page, per-day forecast, page numbers, print language toggle. Tested on the George Town (zh) and Reykjavík (en) handbooks.
- 2026-12-03 — Language switch covers saved trips: `/api/geo/names` (Wikidata labels) and `/api/geo/place-name` (city name in the other language, must match exactly and lie in the trip's country — 赫本 → Höfn, never Bern). Applied to trip header, overview, itinerary, map, transport, trip cards, picker, archive and handbook. Tested on the Reykjavík · Höfn · Akureyri trip in English: no Chinese left. City names unified (Simplified Chinese only, or all English); AI replies in the language the user writes in.
- 2026-12-03 — Interactive maps (Leaflet; Geoapify "positron" tiles proxied by the server with disk cache — key never in the browser): trip 地图 tab with day chips + stop list, plan page map. Planner uses real road travel (Geoapify Route Matrix per day: reorder stops by travel time, schedule with routed leg times, walk ≤1.5 km else taxi) + cross-day swap balancing; plan page / saved trip / handbook show "步行约 N 分钟 / 打车约 N 分钟". Trip workspace grouped into 计划 / 吃住玩 / 准备 / 回顾. Mobile (375 px) pass across all pages. "查看评价" links (Google Maps) on places. Optional Transitous public transport (off until TRANSITOUS_CONTACT is set — terms: non-commercial, source code published). Slow-lookup progress messages; trip destination data prefetched. Web `typecheck` script added; handbook type errors fixed.
- 2026-12-01 — Handbook redesigned (cover photo, maps, day pages, credits). Static map endpoint `/api/geo/staticmap` (~10–40 credits per map, cached).
- 2026-12-01 — My Trips completed: list grouped by phase with countdown and totals; Sights / Food / Stay tabs (Wikidata + Geoapify + AI picks, one-click add to a day, per-day areas for multi-city trips); Transport tab (Geoapify routing per leg, mode saved to the itinerary, Google Maps link for transit); Export tab (printable handbook → PDF, .ics calendar, backup link). Tested on George Town, Reykjavík multi-city and Tokyo trips.
- 2026-12-01 — Planner meals from real OSM restaurants (Geoapify) near each stop, filtered by opening hours on that date; hours shown in plans and saved trips. Tested: 3-day George Town plan, 6/6 meals filled.
- 2026-12-01 — Geoapify connected: 吃住玩 panel (restaurants / cafés / stays / sights) on city pages; AI picks from real lists. Tested with George Town and Reykjavík.
- 2026-12-01 — Country page: clickable city cards, country-wide attractions and signature dishes; placeholder removed. Tested with Iceland and Malaysia.
- 2026-12-01 — Explore: accent-insensitive country search, worldwide city/region search (Nominatim), new city/region page; tested with 雷克雅未克 / Reykjavik, Hakodate, Bali, Kyushu, São Paulo, 大理, 槟城.
- 2026-12-01 — Travel archive: memories with photos, viewer, ratings, countries visited, travel history.
- 2026-12-01 — Budget manager (expenses, Frankfurter v2 conversion with rate dates, charts) and checklist built and tested.
- 2026-12-01 — AI chat planner (Gemini free tier / Groq / Ollama), country → city suggestions with real climate, multi-city plans, variety and generic-place rules in the engine.
- 2026-12-01 — Intelligent planner (rule-based) built and tested end to end; fixed an effect-cleanup crash in the loading notice.
- 2026-11-30 — Backup & restore (export, import preview, merge / replace, rollback on errors, automatic snapshots) built and tested.
- 2026-11-30 — Trips & itinerary (API, list, form, workspace, activities, notes) built and tested in the browser.
- 2026-11-30 — Phase 1 foundation; Phase 2 World Explorer + country pages; landmark mapping system; image display (parked); checklist created.
