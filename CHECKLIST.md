# Travel Atlas — Development Checklist

Last updated: 2026-11-30 (trips & itinerary done)

Rule: **functionality first, visual refinement last.** A feature is ✅ only when it has been run and checked
(unit tests and/or in the browser). Features that already work are not reworked unless a bug is found.

Legend: ✅ done & tested · 🟡 implemented, not fully tested · 🟠 partially implemented · ⬜ not started · ⛔ blocked

---

## 0. Blockers / actions for the owner

- ⛔ `server/.env` does not exist → Wikimedia Commons rate-limits the server (HTTP 429); landmark matching is stalled at 29/250.
  Add `WIKIMEDIA_CONTACT=<your email>` and restart the backend.
- ⛔ Free API keys not configured yet (needed for P4–P7): `OPENTRIPMAP_API_KEY`, `GEOAPIFY_API_KEY`, `ORS_API_KEY` (see `server/.env.example`).
- ✅ Type check + build passed on the owner's machine (2026-11-30, before trips work). Re-run after each milestone.

## ▶ Resume here (paused 2026-11-30 16:47)

**Current task: Intelligent planner (rule-based)** — user asked to finish this before city pages.

Done and on the device:
- Server: `server/src/planner/*` (types, categories with 70+ Wikidata types verified, wikidataSource, weather, ruleEngine, service), `routes/planner.ts` (`/api/geo/cities`, `/api/planner/plans…`), migration v3 `planner_plans` (also in backups), landmark job pauses while planning. Tests 44/44.
- Verified live: city search (京都 → 京都市), Kyoto 3-day plan from 121 real places, real forecast (rainy day → museum day), meal suggestions, fill of short days, cached re-plan 1.3 s.

Written but NOT yet wired in or tested (frontend):
- `web/src/features/planner/*` (types, queries, labels, draft, fields, DestinationPicker, PlannerForm, GuidedPlanner, GeneratingNotice, useGenerate), `web/src/pages/PlannerPage.tsx`, `web/src/pages/PlanPage.tsx`, i18n keys (zh/en complete), `iconFor` exported from WeatherCard.
- `web/src/router.tsx` on the device still shows the placeholder for /planner — the new routes are only in the local copy, so the running app is unaffected.

Next steps:
1. Commit router.tsx (routes `planner`, `planner/:id`); add `planner_plans` to BackupPanel TABLES.
2. Browser-test: guided flow, form flow, plan view, reorder / move day / remove / add alternative, regenerate day, save as trip → trip workspace, delete plan, EN language.
3. Owner runs `npm run typecheck` + `npm run build` in web and server.
4. Mark planner done here, then continue priority list (city search/page/places → maps → budget/checklist → PDF → archive → login).

---

## 1. Status of the whole application

### Foundation
- ✅ Vite + React + TypeScript project, Tailwind design tokens sampled from the original screenshots
- ✅ Layout: top bar with "更多" menu, mobile menu, footer, page header pattern, 404 page
- ✅ 中文 / EN switching; missing translation keys fail the TypeScript build
- ✅ Backend: Hono + SQLite, versioned migrations (v1 full schema, v2 landmark profiles)
- ✅ Data-provider layer: cache, rate limiting, daily quota guard, retries, stale-cache fallback, duplicate-request merging (unit-tested)
- ✅ Provider status endpoint (`/api/system/providers`)

### World Explorer
- ✅ All 250 countries/territories (world-countries, ODbL), Chinese + English names
- ✅ Search by Chinese/English name, capital, ISO code; continent filter; "show more" paging
- ✅ Country page: key facts, Wikipedia introduction (Simplified Chinese, English fallback with notice), capital weather + 7-day forecast (Open-Meteo), most populous cities (Wikidata), sources and licences shown
- 🟡 Country → landmark mapping: 64 hand-checked countries + automatic ranking for the rest; **29/250 built** (stalled, see blockers); automatic picks not yet reviewed
- 🟡 City landmark photos: code done, none built yet (queued behind countries)
- 🟡 Landmark review panel on 数据与备份 page: written, not yet checked in the browser
- 🟠 Popular-city cards are not clickable yet (no city page)

### Country and city information
- ⬜ City search (any city worldwide)
- ⬜ City page: overview, weather, map, attractions, restaurants, cafés, accommodation, sources
- ⬜ Place detail view; save place to favourites / to a trip

### Real travel data integration
- ✅ Wikidata, Wikipedia, Wikimedia Commons, Open-Meteo
- 🟠 Registered in provider layer but no adapter/endpoint yet: OpenTripMap, Geoapify, openrouteservice, Frankfurter, Nominatim

### Search and filtering
- ✅ Country search + continent filter
- ⬜ City search, place category filters, trip search

### Itinerary creation and management (backbone for budget, map, planner, PDF)
- ✅ Trips API (create / read / update / delete) with validation; one day per date, max 90 days (7 unit tests)
- ✅ My trips list (cards per original design, phase derived from dates), delete with confirmation
- ✅ New / edit trip form: country picker (all 250), city, auto destination name, dates, travellers, budget + currency (all ISO currencies), client + server validation
- ✅ Changing dates keeps activities; activities on removed days move to the last day (never deleted)
- ✅ Trip workspace with all 12 tabs from the original design; built: 概览, 每日行程, 目的地指南 (Wikipedia intro + weather), 旅行笔记. Others show "coming in phase N" honestly
- ✅ Activities: add, edit inline with autosave + save status, delete with confirmation, move up/down, move to another day; invalid drafts are never saved
- ✅ Day notes and trip notes with autosave
- ✅ Provenance badges on activities (user-entered vs verified source)

### Intelligent itinerary planning (rule-based, no paid AI)
- 🟡 In progress — server done and tested (44/44); frontend written, not yet wired/tested (see Resume here)
- ⬜ Planner form (destination, dates, travellers, budget, currency, preferences, pace)
- ⬜ Real places → daily clusters → ordered days with meal breaks; opening hours / weather when available; regenerate one day

### Interactive maps
- ⬜ Leaflet + OpenStreetMap maps (city, trip day, all trip places), category markers
- ⬜ Real routes and distances (openrouteservice); never straight-line presented as road distance

### Travel budget management
- 🟠 Expenses table exists
- ⬜ Expenses CRUD, categories, planned vs actual vs remaining (uses trip budget), per-day / per-person, history
- ⬜ Currency conversion via Frankfurter with rate date shown
- ⬜ Checklist (清单) CRUD with categories, assignee, progress

### PDF travel guide
- ⬜ A4 printable handbook from saved trip data, page numbers, sections, attributions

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

### Accounts and collaboration (agreed to keep; scheduled after core features)
- ⬜ Email login, invite companions, owner / editor / viewer roles

---

## 2. Priority order for the remaining work

1. **Stabilise** — owner adds `.env` contact + keys; fix anything `typecheck` / `build` reports.
2. ✅ **Trips core** — done 2026-11-30.
3. ✅ **Backup & restore** — done 2026-11-30.
4. **City search, city page and real places** — Nominatim search, OpenTripMap attractions, Geoapify restaurants / cafés / hotels, place detail, save to trip / favourites.
5. **Interactive maps** — Leaflet maps for city and trip days; openrouteservice routes.
6. **Budget + checklist** — expenses, comparisons, Frankfurter conversion; checklist.
7. **Intelligent planner** — rule-based engine on top of 4 + 5.
8. **PDF handbook.**
9. **Travel archive** — memories, photos, visited countries.
10. **Login & collaboration.**

---

## 3. Final polishing stage (do NOT work on these before the features above are done)

- ⏸ **Image presentation** (owner not satisfied). Current state kept as-is: adaptive frame + blurred backdrop on country hero,
  smart fill on cards, full-image viewer. Known complaints: landmark photos cropped/blurry/incomplete on detail pages.
  Revisit the whole approach (hero/card layout, resolution choice) together with the owner. Test bench: `/dev/images` (dev only).
- ⏸ Visual review of all 250 country landmark photos; move weak automatic picks (e.g. Andorra, Angola) to the hand-checked list.
- ⏸ Home page hero photo choice.
- ⏸ Remove Vite template leftovers (`web/src/App.tsx`, `App.css`, `index.css`, `assets/`).
- ⏸ Responsive / accessibility pass across all pages.
- ⏸ Server validation messages are English only; localise error codes in the UI.
- ⏸ Drag-and-drop reordering of activities (up/down + move-to-day work today).

---

## Change log

- 2026-11-30 — Backup & restore (export, import preview, merge / replace, rollback on errors, automatic snapshots) built and tested.
- 2026-11-30 — Trips & itinerary (API, list, form, workspace, activities, notes) built and tested in the browser.
- 2026-11-30 — Phase 1 foundation; Phase 2 World Explorer + country pages; landmark mapping system; image display (parked); checklist created.
