# DESIGN — Kairo Visual System (V1)

## 1. Principles
- **Calm, warm & cozy.** Paper-like surfaces, soft rounded geometry.
- **Flat.** Hierarchy comes from borders, spacing, and type — **zero heavy drop shadows**.
- **Generous but full.** Plenty of padding inside cards; the grid uses the screen width without big empty side margins.
- **Light mode only.** No dark mode in V1.
- **Honest states.** "Empty" and "not built yet" always look different.

## 2. Color Tokens

| Token | Hex | Usage |
|---|---|---|
| `--color-canvas` | `#F4F3EE` | Page background (Warm Cream) |
| `--color-card` | `#FAF9F6` | Card surfaces (Soft White) |
| `--color-ink` | `#1E1E1E` | Primary text, **active nav pill**, primary buttons (Charcoal) |
| `--color-ink-muted` | `#6B6A65` | Secondary text, labels |
| `--color-ink-faint` | `#9A988F` | Placeholders, meta text, Phase 3 notes |
| `--color-border` | `#E5E3DC` | All borders (`1px solid`) |
| `--color-success` | `#5C8D76` | Completed states (Sage Green) |
| `--color-accent` | `#D97736` | Progress bars, priority tags (Muted Orange) |
| `--color-accent-ink` | `#B4602A` | Orange text on orange tints (AA-friendly) |
| `--color-on-ink` | `#FAF9F6` | Text on charcoal |
| `--color-cream-deep` | `#EFEDE6` | Hover fills, Low tag, neutral pills |

Tints: sage at 12–14% (completed), orange at 12–16% (tags, progress track).

### Priority tags
| Priority | Background | Text |
|---|---|---|
| High | orange 16% | `#B4602A` |
| Medium | `#F5E9DD` (light apricot-cream) | `#B9763F` |
| Low | `#EFEDE6` (cream) | `#6B6A65` |

### Project status pills
| Status | Treatment |
|---|---|
| Active | orange tint, orange-ink text |
| Planned | cream, charcoal text |
| On Hold | cream, muted text |
| Needs Refinement | soft-white, orange-ink text, orange-tint border |
| Completed | sage tint, sage text |
| Archived | transparent, faint text; card dimmed |

## 3. Typography
- **Primary font:** **Poppins** (400, 500, 600) loaded from Google Fonts.
- **Stack:** `"Poppins", system-ui, sans-serif`.
- Scale: `12px` meta · `13–14px` body-small · `15px` body · `18px` card title · `28px` page title.
- Weights: 400 body, 500 labels/pills/buttons, 600 titles & dates.
- Line-height `1.5` body, `1.25` headings.

## 4. Shape & Elevation (Cozy Geometry)
- **Cards:** `22px` radius (range 20–24px).
- **Inner elements** (inputs, list rows, empty-state boxes, dialogs' fields): `14px`.
- **Fully rounded (`999px`):** all buttons, nav pills, status pills, tags, progress bars, checkboxes.
- **Dialogs:** `22px` radius, 1px border, translucent charcoal backdrop.
- **Borders:** `1px solid #E5E3DC` on cards, inputs, dialogs.
- **Shadows:** none. Only a focus outline for accessibility.

## 5. Spacing
4px base scale: `4 · 8 · 12 · 16 · 24 · 32 · 48`.
- Card padding: `24px` desktop, `18px` mobile.
- Grid gap: `20px` desktop, `16px` tablet/mobile.

## 6. Layout

### 6.1 Container
- `max-width: 1360px`, centered, **`24px` side padding** on desktop (16px on mobile).
- The top bar uses the same container so nav and grid edges align.

### 6.2 Top Navigation
- Brand on the left, **pill navigation** (`Today · Projects · Calendar`) centered, storage status on the right.
- Pills sit inside a bordered soft-white track. **Active:** charcoal bg, soft-white text. **Inactive:** muted ink; hover → cream fill.

### 6.3 Bento Grid
- **Desktop (≥ 1024px):** 3 columns; cards span via `.span-2`, `.span-3`, `.row-2`.
- **Tablet (640–1023px):** 2 columns.
- **Mobile (< 640px):** single column; spans collapse; nav pills fill the width.

### 6.4 Today layout (desktop)
| Row | Columns |
|---|---|
| 1 | Top Priorities (span 2) · Quick Add + today's progress |
| 2 | Today's Schedule (span 2) · Upcoming Events *(Phase 3)* |
| 3 | Active Projects snapshot (span 3) |

### 6.5 Projects layout
Header row: title + `+ New Project` (primary pill). Project cards flow 3-up on desktop.

## 7. Components
- **Card:** soft-white, 1px border, 22px radius, header (title + meta/actions), optional footer.
- **Buttons:** primary = charcoal pill; secondary = bordered soft-white pill; small `+ Add …` pills in card headers; icon buttons (Edit/Delete) are 32px circles, muted until hover.
- **Checkbox:** 20px circle; checked = sage fill with white check; completed text turns sage with strikethrough.
- **Progress bar:** 8px, orange fill on orange-tint track, fully rounded.
- **Time block row:** time range column + title; the current block gets an orange left accent; past blocks are muted.
- **Status selector:** native `<select>` styled as a pill with a chevron, colored per status.
- **Dialog form:** stacked labeled fields, inputs with 14px radius, Cancel + primary Save pills.
- **Toast:** small charcoal pill at the bottom for errors.

## 8. States

### Empty (built, but no data yet)
Dashed `14px` box with a friendly, action-oriented prompt in muted ink, e.g.
*"Nothing on your list yet — add your first priority."*

### Not built yet (Phase 3)
Dashed box with **`(Feature coming in Phase 3)`** in faint, italic-free muted text, plus an optional one-line description. Never shows an add button.

### Warning (non-blocking)
Soft note box: orange-tint background, orange-ink text, `14px` radius — e.g. a blackout-day banner on the Today view.

## 9. Accessibility
- Visible keyboard focus (`outline: 2px solid #1E1E1E; outline-offset: 2px`).
- Nav uses `role="tablist"` / `role="tab"` / `aria-selected`; arrow keys switch tabs.
- Icon buttons have `aria-label`s; checkboxes have descriptive labels.
- Dialogs use native `<dialog>` (focus trap, Esc to close).
- Respects `prefers-reduced-motion`.
