# TASKS — Build Plan (V1)

> Build strictly phase by phase. Each phase requires planner review before the next begins.

## Phase 1 — Shell, Theme, Navigation & IndexedDB Wrapper ✅ (2026-12-10)
- [x] `index.html` — semantic shell, top pill nav (Today / Projects / Calendar), view containers
- [x] `styles.css` — design tokens, Warm Cream theme, pill nav, responsive 3-col bento grid
- [x] `db.js` — promise-based IndexedDB wrapper (`tasks`, `projects`, `events`) with `getAll`, `get`, `put`, `delete`, `clear`
- [x] `app.js` — hash-based tab switching, placeholder bento cards per view, DB init check
- [x] Verify: JS syntax checks + `db.js` unit tests against an in-memory IndexedDB shim pass (store creation, put/get/getAll/delete, timestamps, bad store rejection). Live in-browser console check pending planner review.

> Note: ES modules need an `http(s)://` origin. Use GitHub Pages or `python -m http.server` locally — opening `index.html` via `file://` will not load `app.js`.

## Phase 2 — Core Tabs (Today & Projects) ✅ (2026-12-10)
- [x] Visual & layout refinements: Poppins font (Google Fonts), `1360px` max-width (`24px` gutter), cozy rounded geometry (`22px` cards, `14px` inner elements, `999px` pills/buttons/bars), clear empty vs. `(Feature coming in Phase 3)` states
- [x] Remove Phase 1 placeholders and skip auto-seeding (all data user-created and persisted in IndexedDB)
- [x] Today: dynamic date + warm greeting, Top Priorities (`+ Add Priority`, High/Medium/Low tags, sage-green completion, Edit/Delete), Today's Schedule (`+ Add Time Block`, chronological, current block highlight, Edit/Delete), Quick Add, Active Projects snapshot, Upcoming Events Phase 3 notice
- [x] Projects: `+ New Project`, bento cards with Edit/Delete, 6-status pill selector (`Active`, `Planned`, `On Hold`, `Needs Refinement`, `Completed`, `Archived`), auto-calculated muted-orange progress bar, inline task checklist (`+ Add Task`, toggle, Edit/Delete)
- [x] Techfest blackout warning (non-blocking note when due date is Dec 14–17, 2026)
- [x] Verify: JS syntax checks and `db.js` unit tests (including `deleteMany`) pass; live in-browser review pending planner check

## Phase 3 — Calendar Tab (Dec 2026 grid) & JSON Export/Import ✅ (2026-12-10)
- [x] Phase 2 refinements: context-aware project selector (hidden & locked when adding from a project card), optional task `startTime`/`endTime` auto-scheduled on Today, all `dueDate === today` tasks included in Top Priorities sorted `High` → `Medium` → `Low`
- [x] December 2026 month grid with scheduled events, task due dates, and Techfest blackout styling (`Blackout · Techfest` on Dec 14–17, 2026)
- [x] Day detail modal: view / toggle / edit / delete day items, add new event (with optional times & project link), non-blocking blackout warning on Dec 14–17
- [x] Upcoming Events widget on Today tab (live chronological list for next 7 days)
- [x] Settings modal (top-bar gear pill) with JSON Export, JSON Import (`Replace` / `Merge`, schema validation, atomic transaction), and future Cloud Sync note
- [x] Final V1 check: zero Phase 3 placeholders remain, `node --check` passes on `db.js` and `app.js`, export/import unit tests pass (22/22), responsive CSS verified for 375px and 1440px

> **V1 Complete.** Ready for GitHub Pages deployment.
