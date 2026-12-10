# Kairo

A calm, local-first personal & project dashboard for tracking daily priorities, schedules, and active projects — right in your browser with zero build steps.

**Live app:** [https://aman-lab1.github.io/Kairo/#today](https://aman-lab1.github.io/Kairo/#today)

## Features

- **Today** — Dynamic date and greeting, Top Priorities (sorted High → Medium → Low), single-line Quick Add, chronological Today's Schedule (auto-includes today's timed tasks alongside manual time blocks), Upcoming Events (next 7 days), and an Active Projects snapshot.
- **Projects** — Responsive bento cards with 6 project statuses (`Active`, `Planned`, `On Hold`, `Needs Refinement`, `Completed`, `Archived`), auto-calculated progress bars, and inline task checklists.
- **Calendar** — Dynamic monthly grid with month navigation, click-to-view/add day modal, and user-controlled **Blackout Days** (`Mark as Blackout Day`).
- **Settings & Backup** — Local-first IndexedDB storage with full JSON Export and Import (`Replace` or `Merge` by `updatedAt`), ready for future cloud sync.

## Tech Stack

- Vanilla **HTML**, **CSS**, and **JavaScript** (native ES modules)
- **IndexedDB** for local-first persistence
- Zero frameworks, zero bundlers, zero build steps — deployable directly to GitHub Pages

## Run Locally

Because Kairo uses native ES modules, serve the folder over HTTP instead of opening `index.html` directly from the filesystem:

```bash
python -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000) in your browser.
