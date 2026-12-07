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
