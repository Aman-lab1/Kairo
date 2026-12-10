# PRD — Kairo (V1)

## 1. Purpose
**Kairo** is a single, calm, local-first personal & project dashboard to track your **daily schedule**, **priorities**, and **active projects**. Opens instantly in a browser, works offline, and is hosted on GitHub Pages with zero build steps.

## 2. Goals
- See today's priorities and schedule at a glance.
- Track progress on a small set of projects.
- Plan any month on a calendar grid, with optional user-defined blackout days.
- Own my data: everything stored locally in IndexedDB, exportable as JSON.

## 3. Non-Goals (V1)
- ❌ Habits, Money, Self-care tabs
- ❌ Dark mode
- ❌ Accounts, login, or cloud sync (data model is *sync-ready*, but sync ships later)
- ❌ Frameworks or build tooling (no React, no Vite, no bundlers)
- ❌ Hardcoded, placeholder, or auto-seeded data

## 4. Data Ownership — No Seeding
- The app ships **empty**. No projects, tasks, or schedule blocks are pre-loaded or auto-seeded.
- Everything is **created, edited, and deleted by the user** through `+ Add` / `+ New` buttons and persisted in IndexedDB.
- Empty sections show a friendly prompt (e.g. *"Nothing scheduled yet — add your first time block."*).

## 5. Scope — Strictly 3 Tabs

### 5.1 Today (`#today`) — Phase 2
- **Header:** dynamic date (e.g. "Thursday, Dec 10") + warm, time-of-day greeting.
- **Top Priorities card**
  - Lists tasks flagged as today's priorities (due today, undated, or overdue & open).
  - `+ Add Priority` button → form (title, priority, due date, project, "show in Today").
  - Priority tag: `High` / `Medium` / `Low` (muted orange → cream).
  - Checkbox toggles completion (sage-green `#5C8D76` state + strikethrough).
  - Edit / Delete actions per task.
  - Priorities with a future due date appear in a small "Coming up" sub-list.
- **Today's Schedule card**
  - Chronological list of today's time blocks.
  - `+ Add Time Block` (title, start time, end time; end must be after start).
  - Edit / Delete per block; current block is highlighted.
- **Quick Add:** single-line input → adds a Medium-priority task to Today on Enter.
- **Upcoming Events:** chronological list of events and tasks due in the next 7 days.
- **Active Projects snapshot:** progress of projects with status `Active`.

### 5.2 Projects (`#projects`) — Phase 2
- Header with `+ New Project`.
- Responsive bento grid of project cards. Each card supports:
  - **Edit & Delete** — edit name, description, status; deleting a project also deletes its tasks (after confirmation).
  - **6 statuses** via a pill selector: `Active`, `Planned`, `On Hold`, `Needs Refinement`, `Completed`, `Archived`.
  - **Progress bar** (muted orange, fully rounded), **auto-calculated** as completed tasks ÷ total tasks.
  - **Inline task checklist** with `+ Add Task`, checkbox toggle, Edit / Delete per task.

### 5.3 Calendar (`#calendar`)
- Dynamic month grid (defaults to the current month, with Prev / Today / Next navigation).
- Displays scheduled events and task due dates on their day cells; click any day to view items or add a new event.
- Users can check **"Mark as Blackout Day"** when creating or editing an event (`type: "blackout"`) to visually distinguish blocked-off dates on the calendar.

## 6. Technical Requirements
- Vanilla HTML / CSS / JS (native ES modules).
- Runs directly from GitHub Pages.
- Storage: IndexedDB with flat JSON records in `tasks`, `projects`, `events`; every record has `id` and `updatedAt`.
- JSON Export / Import for backup and future migration (Phase 3).
- Desktop-first 3-column bento grid → single column on mobile.

## 7. Success Criteria
- Loads with no console errors on a fresh browser and starts empty.
- All create / edit / delete actions persist across reloads.
- Export → clear data → Import fully restores state (Phase 3).
- Usable at 375px mobile width and 1440px desktop width.
