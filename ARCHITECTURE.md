# ARCHITECTURE — Kairo (V1)

## 1. Constraints
- Static site, **no build step**. Deployable as-is to GitHub Pages.
- Vanilla HTML / CSS / JS using native **ES modules** (`<script type="module">`).
- Local-first: **IndexedDB** is the source of truth.

## 2. File Structure
```
kairo/
├── index.html        # Semantic shell: header, pill nav, one <section> per view
├── styles.css        # Design tokens (CSS vars), base, nav, bento grid, components
├── db.js             # Promise-based IndexedDB wrapper (ES module)
├── app.js            # App bootstrap, tab routing, view rendering (ES module)
├── PRD.md
├── DESIGN.md
├── ARCHITECTURE.md
└── TASKS.md
```

### Responsibilities
| File | Owns | Does NOT own |
|---|---|---|
| `index.html` | Static structure, nav, view containers | Logic, data |
| `styles.css` | All visuals & responsiveness | Inline styles in JS |
| `db.js` | Opening DB, schema/migrations, CRUD, export/import | DOM |
| `app.js` | Routing (hash-based), rendering, event handlers | Direct IndexedDB calls |

## 3. Routing
- Hash-based: `#today`, `#projects`, `#calendar` (works on GitHub Pages without server config).
- Default: `#today`. Active tab persisted in the URL hash.

## 4. IndexedDB Schema
- **DB name:** `personal-dashboard` *(preserved for backward compatibility with existing local data)*
- **Version:** `1`
- All stores use `keyPath: "id"` (string IDs via `crypto.randomUUID()`).
- All records are **flat JSON** (no nested objects beyond simple arrays) and always include `id`, `createdAt`, `updatedAt` (ISO 8601 strings).

### 4.1 `tasks`
```json
{
  "id": "uuid",
  "title": "Finalize project brief",
  "notes": "",
  "status": "todo",            // "todo" | "done"
  "priority": "high",          // "low" | "medium" | "high"
  "dueDate": "2026-06-12",     // YYYY-MM-DD or null
  "startTime": "09:00",        // HH:MM or null (optional; auto-schedules on Today if dueDate === today)
  "endTime": "10:00",          // HH:MM or null (optional)
  "projectId": "uuid-or-null",
  "isTodayPriority": true,
  "completedAt": null,
  "createdAt": "2026-06-10T09:00:00.000Z",
  "updatedAt": "2026-06-10T09:00:00.000Z"
}
```
Indexes: `projectId`, `dueDate`, `status`, `updatedAt`.

### 4.2 `projects`
```json
{
  "id": "uuid",
  "name": "Website Redesign",
  "description": "",
  "status": "active",          // "active" | "planned" | "on-hold" | "needs-refinement" | "completed" | "archived"
  "createdAt": "...",
  "updatedAt": "..."
}
```
Indexes: `status`, `updatedAt`. Progress is **derived** from tasks (`done ÷ total`), never stored. Cards are ordered by status (Active → Archived), then `createdAt`.

### 4.3 `events`
```json
{
  "id": "uuid",
  "title": "Deep work session",
  "date": "2026-06-10",        // YYYY-MM-DD (start)
  "endDate": null,             // YYYY-MM-DD or null (single day)
  "startTime": "09:00",        // HH:MM or null (all-day)
  "endTime": "10:30",
  "type": "event",             // "event" | "blackout"
  "projectId": null,
  "createdAt": "...",
  "updatedAt": "..."
}
```
Indexes: `date`, `type`, `updatedAt`.

**Phase 2 usage:** Today's Schedule "time blocks" are `events` with `type: "event"`, `date` = today, and `startTime`/`endTime` set. Phase 3 reuses the same store for calendar events.

### 4.4 Derived rules (Today tab)
- **Top Priorities** = tasks where `dueDate === today` (any priority, including Low) OR (`isTodayPriority: true` and `dueDate` is null, today, or past & open). Sorted by incomplete first, then strictly `High` → `Medium` → `Low`. Tasks completed on a previous day drop off. Future-dated priorities show under "Coming up".
- **Today's Schedule** = chronological merge of today's `events` (`type: "event"`) AND any `tasks` where `dueDate === today` and `startTime` is set. Completing a scheduled task updates the same record everywhere.
- **Upcoming Events** = chronological list of `events` and `tasks` with dates in the next 7 days (`today < date <= today + 7d`).
- **Quick Add** creates `{ priority: "medium", dueDate: today, startTime: null, endTime: null, isTodayPriority: true, projectId: null }`.
- **Project tasks** are tasks with `projectId` set; adding from a project card locks `projectId` to that project.
- Deleting a project deletes its tasks (after confirmation).

### 4.5 Sync-readiness
- `id` is a UUID → globally unique, safe to upsert into Supabase.
- `updatedAt` on every write → enables last-write-wins merge later.
- Flat records map 1:1 to SQL tables (`tasks`, `projects`, `events`).
- Deletes are hard deletes in V1; a `deletedAt` tombstone can be added in a later version for sync.

## 5. `db.js` API
```js
await db.init();                       // open + create stores (idempotent)
await db.getAll(store);                // → Array
await db.get(store, id);               // → Object | undefined
await db.put(store, record);           // upsert; auto-sets id/createdAt/updatedAt
await db.delete(store, id);
await db.deleteMany(store, ids);       // single transaction
await db.clear(store);
await db.count(store);
await db.exportAll();                  // → backup object (Phase 3)
await db.importAll(backup, { mode });  // "replace" | "merge" (Phase 3)
```
`store` ∈ `"tasks" | "projects" | "events"`.

## 6. JSON Export / Import Strategy (Phase 3)

### Export format
```json
{
  "app": "personal-dashboard",
  "schemaVersion": 1,
  "exportedAt": "2026-12-10T10:00:00.000Z",
  "data": {
    "tasks":    [ ... ],
    "projects": [ ... ],
    "events":   [ ... ]
  }
}
```
- Downloaded as `personal-dashboard-backup-YYYY-MM-DD.json` via `Blob` + `URL.createObjectURL`.

### Import rules
1. Parse & validate: `app` matches, `schemaVersion` supported, `data` has the 3 arrays, each record has `id` + `updatedAt`.
2. **Replace mode** (default): clear all stores, then write all records in a single transaction.
3. **Merge mode**: upsert per record; keep whichever copy has the newer `updatedAt`.
4. All writes in one `readwrite` transaction across the 3 stores → atomic (all-or-nothing).
5. Re-render the current view after import.

## 7. No Seeding & Generic Blackout Days
- The app **never auto-seeds** data. The database starts empty; all projects, tasks, and events are user-created.
- Blackout days are **user-defined**: checking `"Mark as Blackout Day"` on an event stores `type: "blackout"`, which applies the hatched calendar cell styling and blackout tags dynamically.

## 8. Rendering Model (`app.js`)
- In-memory `state = { tasks, projects, events }` loaded via `db.getAll`.
- Every mutation: `db.put` / `db.delete` → reload state → re-render all views (data is small; keeps logic simple and consistent).
- All user text is inserted with `textContent` (no `innerHTML` with user data).
- Forms and confirmations use a single native `<dialog>` element.
