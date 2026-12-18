/**
 * app.js — Bootstrap, hash-based tab routing, and view rendering.
 * V1 Complete: Today, Projects, Calendar, and JSON Backup/Restore.
 */
import db, { STORES } from './db.js';
import sync from './sync.js';

/* ==========================================================================
   Constants
   ========================================================================== */
const ROUTES = ['today', 'projects', 'routine', 'calendar'];
const DEFAULT_ROUTE = 'today';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const PRIORITIES = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

const PROJECT_STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'planned', label: 'Planned' },
  { value: 'on-hold', label: 'On Hold' },
  { value: 'needs-refinement', label: 'Needs Refinement' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
];
const STATUS_RANK = Object.fromEntries(PROJECT_STATUSES.map((s, i) => [s.value, i]));

const ICONS = {
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M14 7l3 3"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  pencilStrike: '<svg class="pencil-strike" aria-hidden="true" viewBox="0 0 200 16" preserveAspectRatio="none"><path class="pencil-strike__p1" pathLength="100" d="M2 9.4 C 52 6.2, 126 11.4, 198 7.2" /><path class="pencil-strike__p2" pathLength="100" d="M4 7.3 C 68 11.6, 138 7.1, 197 10.5" /></svg>',
};

/* ==========================================================================
   State
   ========================================================================== */
const nowInit = new Date();
const state = {
  tasks: [],
  projects: [],
  events: [],
  routines: [],
  ready: false,
  calYear: nowInit.getFullYear(),
  calMonth: nowInit.getMonth(),
  expandedNotes: new Set(),
  justCompleted: new Set(),
};

/* ==========================================================================
   Date helpers (local time, never UTC, for YYYY-MM-DD)
   ========================================================================== */
const pad = (n) => String(n).padStart(2, '0');
const toISODate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nowHHMM = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function parseISODate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDaysISO(iso, days) {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

const formatShortDate = (s) => parseISODate(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const formatFullDate = (s) => parseISODate(s).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const formatHeaderDate = (d) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

function formatTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function formatTimeRange(startTime, endTime) {
  if (!startTime) return 'All day';
  return endTime ? `${formatTime(startTime)} – ${formatTime(endTime)}` : formatTime(startTime);
}

function greeting(hour) {
  if (hour < 5) return 'Good evening';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function eventMatchesDate(e, iso) {
  if (!e.date) return false;
  if (e.date === iso) return true;
  return Boolean(e.endDate && iso >= e.date && iso <= e.endDate);
}

function blackoutEventsForDate(iso) {
  return iso ? state.events.filter((e) => e.type === 'blackout' && eventMatchesDate(e, iso)) : [];
}

const isBlackoutDate = (iso) => blackoutEventsForDate(iso).length > 0;

function validateTimeRange(startTime, endTime) {
  if (endTime && !startTime) return 'Add a start time before setting an end time.';
  if (startTime && endTime && endTime <= startTime) return 'End time must be after start time.';
  return null;
}

/* ==========================================================================
   DOM helpers
   ========================================================================== */
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value; // static markup only — never user data
    else if (key === 'on') for (const [ev, fn] of Object.entries(value)) node.addEventListener(ev, fn);
    else if (typeof value !== 'string' && key in node) node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child != null && child !== false) node.append(child);
  }
  return node;
}

const $ = (sel) => document.querySelector(sel);

function iconButton(icon, label, onClick, { danger = false, dataId = null } = {}) {
  return el('button', {
    type: 'button',
    class: `icon-btn${danger ? ' icon-btn--danger' : ''}`,
    'aria-label': label,
    title: label,
    'data-id': dataId,
    html: ICONS[icon],
    on: { click: onClick },
  });
}

function addButton(label, onClick, { primary = false } = {}) {
  return el('button', {
    type: 'button',
    class: `btn ${primary ? 'btn--primary' : 'btn--small'}`,
    on: { click: onClick },
  }, [el('span', { class: 'btn__icon', 'aria-hidden': 'true', text: '+' }), label]);
}

function card({ title, meta, actions, span, className, body = [] }) {
  return el('article', { class: ['card', span, className].filter(Boolean).join(' ') }, [
    el('div', { class: 'card__header' }, [
      el('div', { class: 'card__heading' }, [
        el('h2', { class: 'card__title', text: title }),
        meta ? el('span', { class: 'card__meta', text: meta }) : null,
      ]),
      actions ? el('div', { class: 'card__actions' }, actions) : null,
    ]),
    ...[].concat(body),
  ]);
}

const emptyState = (text, action) => el('div', { class: 'empty' }, [el('p', { text }), action || null]);

function progressBar(pct, label) {
  return el('div', {
    class: 'progress',
    role: 'progressbar',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    'aria-valuenow': String(pct),
    'aria-label': label,
  }, el('div', { class: 'progress__fill', style: `width: ${pct}%` }));
}

function priorityTag(priority) {
  const p = PRIORITIES.find((x) => x.value === priority) || PRIORITIES[1];
  return el('span', { class: `tag tag--${p.value}`, text: p.label });
}

function toast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.hidden = true; }, 3200);
}

/* ==========================================================================
   Dialog (forms, day detail, settings, confirmations) — single native <dialog>
   ========================================================================== */
const modal = document.getElementById('modal');
modal.addEventListener('click', (e) => { if (e.target === modal) modal.close(); });
let activeModalToken = 0;

function presentModal(build, { wide = false } = {}) {
  return new Promise((resolve) => {
    const token = ++activeModalToken;
    let settled = false;
    const finish = (value, { keepOpen = false } = {}) => {
      if (settled) return;
      settled = true;
      modal.removeEventListener('close', onClose);
      if (!keepOpen && activeModalToken === token) {
        modal.classList.remove('modal--wide');
        if (modal.open) modal.close();
      }
      resolve(value);
    };
    const onClose = () => {
      // Ignore stale queued `close` events from a previous dialog transition
      // that fire after the dialog has already been reopened.
      if (activeModalToken !== token || modal.open) return;
      finish(null);
    };
    modal.addEventListener('close', onClose);
    modal.classList.toggle('modal--wide', wide);
    modal.replaceChildren(build(finish));
    if (!modal.open) modal.showModal();
    const first = modal.querySelector('input:not([type="checkbox"]):not([type="file"]), select, textarea, .btn--primary, .btn--danger');
    if (first) first.focus();
  });
}

/**
 * Open a form dialog. Resolves with the values object, or null if cancelled.
 * `fields` items are field definitions or `{ row: [field, field] }`.
 */
function openForm({ title, submitLabel = 'Save', fields, values = {}, validate }) {
  return presentModal((finish) => {
    const controls = {};
    const flat = [];

    const buildField = (f) => {
      flat.push(f);
      const id = `field-${f.name}`;
      let input;
      if (f.type === 'textarea') {
        input = el('textarea', { id, name: f.name, rows: 3, placeholder: f.placeholder, maxlength: '1000' });
      } else if (f.type === 'select') {
        input = el('select', { id, name: f.name }, f.options.map((o) => el('option', { value: o.value, text: o.label })));
      } else if (f.type === 'checkbox') {
        input = el('input', { id, name: f.name, type: 'checkbox', class: 'checkbox' });
      } else {
        input = el('input', { id, name: f.name, type: f.type, placeholder: f.placeholder, autocomplete: 'off', maxlength: f.type === 'text' ? '200' : null });
      }
      if (f.type === 'checkbox') input.checked = Boolean(values[f.name]);
      else input.value = values[f.name] ?? '';
      controls[f.name] = input;

      if (f.type === 'checkbox') {
        return el('label', { class: 'field field--check' }, [input, el('span', { text: f.label })]);
      }

      let hint = null;
      if (f.hint) {
        hint = el('p', { class: 'note note--warn', role: 'status', hidden: true });
        const update = () => {
          const msg = f.hint(input.value);
          hint.textContent = msg || '';
          hint.hidden = !msg;
        };
        input.addEventListener('input', update);
        input.addEventListener('change', update);
        update();
      }
      return el('div', { class: 'field' }, [
        el('label', { class: 'field__label', for: id, text: f.label }),
        input,
        hint,
      ]);
    };

    const nodes = fields.map((f) => (f.row ? el('div', { class: 'field-row' }, f.row.map(buildField)) : buildField(f)));
    const error = el('p', { class: 'form-error', role: 'alert', hidden: true });

    const read = () => Object.fromEntries(flat.map((f) => [
      f.name,
      f.type === 'checkbox' ? controls[f.name].checked : controls[f.name].value,
    ]));

    const form = el('form', {
      class: 'modal__form',
      novalidate: true,
      on: {
        submit: (e) => {
          e.preventDefault();
          const vals = read();
          const missing = flat.find((f) => f.required && !String(vals[f.name]).trim());
          const msg = missing ? `${missing.label} is required.` : validate?.(vals);
          if (msg) {
            error.textContent = msg;
            error.hidden = false;
            (missing ? controls[missing.name] : form.querySelector('input, select')).focus();
            return;
          }
          finish(vals);
        },
      },
    }, [
      ...nodes,
      error,
      el('div', { class: 'modal__actions' }, [
        el('button', { type: 'button', class: 'btn', text: 'Cancel', on: { click: () => finish(null) } }),
        el('button', { type: 'submit', class: 'btn btn--primary', text: submitLabel }),
      ]),
    ]);

    return el('div', { class: 'modal__inner' }, [
      el('h2', { class: 'modal__title', id: 'modal-title', text: title }),
      form,
    ]);
  });
}

function confirmDialog({ title, message, confirmLabel = 'Delete' }) {
  return presentModal((finish) => el('div', { class: 'modal__inner' }, [
    el('h2', { class: 'modal__title', id: 'modal-title', text: title }),
    el('p', { class: 'modal__text', text: message }),
    el('div', { class: 'modal__actions' }, [
      el('button', { type: 'button', class: 'btn', text: 'Cancel', on: { click: () => finish(false) } }),
      el('button', { type: 'button', class: 'btn btn--danger', text: confirmLabel, on: { click: () => finish(true) } }),
    ]),
  ])).then(Boolean);
}

/* ==========================================================================
   Data layer
   ========================================================================== */
async function loadState() {
  const [tasks, projects, events, routines] = await Promise.all([
    db.getAll(STORES.TASKS),
    db.getAll(STORES.PROJECTS),
    db.getAll(STORES.EVENTS),
    db.getAll(STORES.ROUTINES),
  ]);
  Object.assign(state, { tasks, projects, events, routines });
}

/** Run a write, then reload state and re-render everything. */
async function mutate(fn) {
  try {
    await fn();
  } catch (error) {
    console.error('[app] Save failed:', error);
    toast('Couldn’t save that change — please try again.');
  }
  try {
    await loadState();
  } catch (error) {
    console.error('[app] Reload failed:', error);
  }
  render();
}

function syncPushBg(store, record) {
  if (!sync.isConfigured() || !record) return;
  try {
    sync.pushRecord(store, record).catch((err) => console.warn('[sync] push failed:', err?.message || err));
  } catch (err) {
    console.warn('[sync] push failed:', err?.message || err);
  }
}

function syncDeleteBg(store, id) {
  if (!sync.isConfigured() || !id) return;
  try {
    sync.deleteRecord(store, id).catch((err) => console.warn('[sync] delete failed:', err?.message || err));
  } catch (err) {
    console.warn('[sync] delete failed:', err?.message || err);
  }
}

async function saveRecord(store, record) {
  const saved = await db.put(store, record);
  syncPushBg(store, saved);
  return saved;
}

async function removeRecord(store, id) {
  await db.delete(store, id);
  syncDeleteBg(store, id);
}

const byCreated = (a, b) => (a.createdAt || '').localeCompare(b.createdAt || '');
function bySortOrder(a, b) {
  const aNum = typeof a.sortOrder === 'number' ? a.sortOrder : null;
  const bNum = typeof b.sortOrder === 'number' ? b.sortOrder : null;
  if (aNum !== null && bNum !== null && aNum !== bNum) return aNum - bNum;
  if (aNum !== null && bNum === null) return -1;
  if (aNum === null && bNum !== null) return 1;
  return byCreated(a, b);
}
const byTaskOrder = (a, b) =>
  (a.status === 'done') - (b.status === 'done') ||
  (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1) ||
  bySortOrder(a, b);
const byTimeOrder = (a, b) =>
  (a.startTime || '99:99').localeCompare(b.startTime || '99:99') ||
  (a.endTime || '99:99').localeCompare(b.endTime || '99:99') ||
  byCreated(a, b);

function sortedProjects() {
  return [...state.projects].sort((a, b) =>
    (STATUS_RANK[a.status] ?? 99) - (STATUS_RANK[b.status] ?? 99) || byCreated(a, b));
}

function projectById(id) {
  return id ? state.projects.find((p) => p.id === id) || null : null;
}

function projectOptions() {
  return [{ value: '', label: 'No project' }, ...sortedProjects().map((p) => ({ value: p.id, label: p.name }))];
}

function projectStats(projectId) {
  const tasks = state.tasks.filter((t) => t.projectId === projectId).sort(byTaskOrder);
  const done = tasks.filter((t) => t.status === 'done').length;
  const total = tasks.length;
  return { tasks, done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}

/**
 * Top Priorities inclusion & sorting:
 * - Any task with dueDate === today (including Low priority) appears in current.
 * - Any task flagged isTodayPriority with no dueDate, today, or overdue & open appears in current.
 * - Completed tasks from previous days drop off.
 * - Future-dated isTodayPriority tasks appear in "Coming up".
 * - Sorted strictly High -> Medium -> Low (open tasks before done tasks).
 */
function todayPriorities(today) {
  const current = [];
  const later = [];
  for (const t of state.tasks) {
    const dueToday = t.dueDate === today;
    if (!dueToday && !t.isTodayPriority) continue;

    if (!dueToday && t.dueDate && t.dueDate > today) {
      later.push(t);
      continue;
    }
    if (!dueToday && t.status === 'done' && t.completedAt) {
      const d = new Date(t.completedAt);
      if (!Number.isNaN(d.getTime()) && toISODate(d) < today) continue;
    }
    current.push(t);
  }
  current.sort(byTaskOrder);
  later.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || byTaskOrder(a, b));
  return { current, later };
}

/** Chronological items for a given date (events + blackout entries + tasks due on date). */
function itemsForDate(iso) {
  const events = state.events
    .filter((e) => eventMatchesDate(e, iso))
    .map((e) => ({ kind: 'event', record: e, startTime: e.startTime || '', endTime: e.endTime || '', createdAt: e.createdAt }));
  const tasks = state.tasks
    .filter((t) => t.dueDate === iso)
    .map((t) => ({ kind: 'task', record: t, startTime: t.startTime || '', endTime: t.endTime || '', createdAt: t.createdAt }));
  return [...events, ...tasks].sort(byTimeOrder);
}

/** Tasks unfinished from a previous day that have not been dismissed today. */
function rolloverTasks(today) {
  return state.tasks
    .filter((t) => t.status === 'todo' && t.dueDate && t.dueDate < today && t.rolloverDismissedDate !== today)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || byTaskOrder(a, b));
}

/** Active routines matching a given YYYY-MM-DD date. */
function routinesForDate(iso) {
  const dow = parseISODate(iso).getDay();
  return state.routines
    .filter((r) => {
      if (!r.startDate || iso < r.startDate) return false;
      if (r.endDate && iso > r.endDate) return false;
      if (r.recurrence === 'daily') return true;
      return Array.isArray(r.daysOfWeek) && r.daysOfWeek.includes(dow);
    })
    .sort(byTimeOrder);
}

/** Chronological items for Today's Schedule: today's events + timed tasks + matching routines. */
function todayScheduleItems(today) {
  const events = state.events
    .filter((e) => eventMatchesDate(e, today) && e.type !== 'blackout')
    .map((e) => ({ kind: 'event', record: e, startTime: e.startTime || '', endTime: e.endTime || '', createdAt: e.createdAt }));
  const scheduledTasks = state.tasks
    .filter((t) => t.dueDate === today && Boolean(t.startTime))
    .map((t) => ({ kind: 'task', record: t, startTime: t.startTime, endTime: t.endTime || '', createdAt: t.createdAt }));
  const routines = routinesForDate(today)
    .map((r) => ({ kind: 'routine', record: r, startTime: r.startTime || '', endTime: r.endTime || '', createdAt: r.createdAt }));
  return [...events, ...scheduledTasks, ...routines].sort(byTimeOrder);
}

function validateDateRange(startDate, endDate) {
  if (endDate && startDate && endDate < startDate) return 'End date must be on or after start date.';
  return null;
}

/** Events and tasks due in the next 7 days (after today), expanding multi-day events across each day. */
function upcomingItems(today) {
  const result = [];
  for (let offset = 1; offset <= 7; offset += 1) {
    const day = addDaysISO(today, offset);
    for (const e of state.events) {
      if (eventMatchesDate(e, day)) {
        result.push({
          kind: 'event',
          date: day,
          startTime: e.startTime || '',
          endTime: e.endTime || '',
          createdAt: e.createdAt,
          record: e,
        });
      }
    }
    for (const t of state.tasks) {
      if (t.dueDate === day) {
        result.push({
          kind: 'task',
          date: day,
          startTime: t.startTime || '',
          endTime: t.endTime || '',
          createdAt: t.createdAt,
          record: t,
        });
      }
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || byTimeOrder(a, b));
}

/* ---------- Tasks ---------- */
function taskFields({ hideProject = false } = {}) {
  const fields = [
    { name: 'title', label: 'Task', type: 'text', required: true, placeholder: 'What needs doing?' },
    {
      row: [
        { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES },
        { name: 'dueDate', label: 'Due date', type: 'date' },
      ],
    },
    {
      row: [
        { name: 'startTime', label: 'Start time (optional)', type: 'time' },
        { name: 'endTime', label: 'End time (optional)', type: 'time' },
      ],
    },
  ];
  if (!hideProject) {
    fields.push({
      name: 'projectId',
      label: 'Project',
      type: 'select',
      options: projectOptions(),
    });
  }
  fields.push({ name: 'notes', label: 'Notes / Description (optional)', type: 'textarea', placeholder: 'Meeting links, pointers, sub-details…' });
  fields.push({ name: 'isTodayPriority', label: 'Show in Today’s priorities', type: 'checkbox' });
  return fields;
}

async function openTaskForm(task, { lockedProject = null, ...defaults } = {}) {
  const isNew = !task;
  const hideProject = Boolean(lockedProject);
  const initial = task
    ? {
      ...task,
      notes: task.notes || '',
      projectId: task.projectId || '',
      dueDate: task.dueDate || '',
      startTime: task.startTime || '',
      endTime: task.endTime || '',
    }
    : {
      title: '',
      notes: '',
      priority: 'medium',
      dueDate: toISODate(),
      startTime: '',
      endTime: '',
      projectId: lockedProject ? lockedProject.id : '',
      isTodayPriority: true,
      ...defaults,
    };

  const title = isNew
    ? (lockedProject ? `Add task · ${lockedProject.name}` : 'Add priority')
    : 'Edit task';

  const values = await openForm({
    title,
    submitLabel: isNew ? 'Add task' : 'Save changes',
    fields: taskFields({ hideProject }),
    values: initial,
    validate: (v) => validateTimeRange(v.startTime, v.endTime),
  });
  if (!values) return false;

  await mutate(() => saveRecord(STORES.TASKS, {
    ...(task || { status: 'todo', completedAt: null, rolloverDismissedDate: null, sortOrder: null }),
    title: values.title.trim(),
    notes: (values.notes || '').trim(),
    priority: values.priority,
    dueDate: values.dueDate || null,
    startTime: values.startTime || null,
    endTime: values.endTime || null,
    projectId: lockedProject ? lockedProject.id : (values.projectId || null),
    isTodayPriority: Boolean(values.isTodayPriority),
  }));
  return true;
}

function acceptRollover(tasks, today) {
  return mutate(() => Promise.all(tasks.map((t) => saveRecord(STORES.TASKS, {
    ...t,
    dueDate: today,
    isTodayPriority: true,
    rolloverDismissedDate: null,
  }))));
}

function dismissRollover(tasks, today) {
  return mutate(() => Promise.all(tasks.map((t) => saveRecord(STORES.TASKS, {
    ...t,
    rolloverDismissedDate: today,
  }))));
}

/* ==========================================================================
   Native progressive enhancement (Capacitor — safe no-op on web)
   ========================================================================== */
function isNativeApp() {
  return Boolean(window.Capacitor?.isNativePlatform?.());
}

function triggerLightHaptic() {
  if (!isNativeApp()) return;
  try {
    window.Capacitor?.Plugins?.Haptics?.impact({ style: 'LIGHT' })?.catch?.(() => {});
  } catch { /* ignore on web / unsupported device */ }
}

function requestNativeNotifications() {
  if (!isNativeApp()) return;
  try {
    window.Capacitor?.Plugins?.LocalNotifications?.requestPermissions()?.catch?.(() => {});
  } catch { /* ignore on web / unsupported device */ }
}

function toggleTask(task) {
  const done = task.status === 'done';
  const nextStatus = done ? 'todo' : 'done';
  const now = new Date().toISOString();
  if (!done) {
    triggerLightHaptic();
    state.justCompleted.add(task.id);
    setTimeout(() => state.justCompleted.delete(task.id), 400);
  } else {
    state.justCompleted.delete(task.id);
  }
  const updatedTask = {
    ...task,
    status: nextStatus,
    completedAt: nextStatus === 'done' ? now : null,
    updatedAt: now,
  };
  return mutate(async () => {
    const saved = await db.put(STORES.TASKS, updatedTask, { preserveTimestamps: true });
    syncPushBg(STORES.TASKS, saved);
    return saved;
  });
}

async function deleteTask(task) {
  const ok = await confirmDialog({ title: 'Delete task?', message: `“${task.title}” will be permanently removed.` });
  if (!ok) return false;
  await mutate(() => removeRecord(STORES.TASKS, task.id));
  return true;
}

async function quickAdd(title) {
  await mutate(() => saveRecord(STORES.TASKS, {
    title,
    notes: '',
    status: 'todo',
    priority: 'medium',
    dueDate: toISODate(),
    startTime: null,
    endTime: null,
    projectId: null,
    isTodayPriority: true,
    completedAt: null,
    rolloverDismissedDate: null,
    sortOrder: null,
  }));
}

/* ---------- Events / Time blocks ---------- */
async function openEventForm(event, { defaultDate = toISODate(), requireTimes = false } = {}) {
  const isNew = !event;
  const fields = [
    { name: 'title', label: 'Title', type: 'text', required: true, placeholder: 'e.g. Deep work session' },
    requireTimes
      ? { name: 'date', label: 'Date', type: 'date', required: true }
      : {
        row: [
          { name: 'date', label: 'Start date', type: 'date', required: true },
          { name: 'endDate', label: 'End date (optional)', type: 'date' },
        ],
      },
    {
      row: [
        { name: 'startTime', label: requireTimes ? 'Start time' : 'Start time (optional)', type: 'time', required: requireTimes },
        { name: 'endTime', label: 'End time (optional)', type: 'time', required: false },
      ],
    },
    { name: 'projectId', label: 'Project (optional)', type: 'select', options: projectOptions() },
  ];
  if (!requireTimes) {
    fields.push({ name: 'isBlackout', label: 'Mark as Blackout Day', type: 'checkbox' });
  }

  const values = await openForm({
    title: isNew ? (requireTimes ? 'Add time block' : 'Add event') : (requireTimes ? 'Edit time block' : 'Edit event'),
    submitLabel: isNew ? (requireTimes ? 'Add block' : 'Add event') : 'Save changes',
    fields,
    values: event
      ? {
        title: event.title,
        date: event.date || defaultDate,
        endDate: event.endDate || '',
        startTime: event.startTime || '',
        endTime: event.endTime || '',
        projectId: event.projectId || '',
        isBlackout: event.type === 'blackout',
      }
      : { title: '', date: defaultDate, endDate: '', startTime: '', endTime: '', projectId: '', isBlackout: false },
    validate: (v) => validateDateRange(v.date, v.endDate) || validateTimeRange(v.startTime, v.endTime),
  });
  if (!values) return false;

  const normalizedEndDate = !requireTimes && values.endDate && values.endDate !== values.date
    ? values.endDate
    : (requireTimes ? (event?.endDate || null) : null);

  await mutate(() => saveRecord(STORES.EVENTS, {
    ...(event || {}),
    title: values.title.trim(),
    date: values.date,
    endDate: normalizedEndDate,
    startTime: values.startTime || null,
    endTime: values.endTime || null,
    type: requireTimes ? (event?.type || 'event') : (values.isBlackout ? 'blackout' : 'event'),
    projectId: values.projectId || null,
  }));
  return true;
}

async function deleteEvent(event) {
  const ok = await confirmDialog({ title: 'Delete event?', message: `“${event.title}” will be permanently removed.` });
  if (!ok) return false;
  await mutate(() => removeRecord(STORES.EVENTS, event.id));
  return true;
}

/* ---------- Routines ---------- */
async function openRoutineForm(routine) {
  const isNew = !routine;
  const initial = routine
    ? {
      title: routine.title || '',
      startTime: routine.startTime || '',
      endTime: routine.endTime || '',
      recurrence: routine.recurrence === 'specific' ? 'specific' : 'daily',
      daysOfWeek: Array.isArray(routine.daysOfWeek) ? routine.daysOfWeek : [],
      startDate: routine.startDate || toISODate(),
      endDate: routine.endDate || '',
    }
    : {
      title: '',
      startTime: '',
      endTime: '',
      recurrence: 'daily',
      daysOfWeek: [1, 2, 3, 4, 5],
      startDate: toISODate(),
      endDate: '',
    };

  const values = await presentModal((finish) => {
    const titleInput = el('input', { id: 'rt-title', type: 'text', placeholder: 'e.g. Morning workout', autocomplete: 'off', maxlength: '200', value: initial.title });
    const startTimeInput = el('input', { id: 'rt-start', type: 'time', value: initial.startTime });
    const endTimeInput = el('input', { id: 'rt-end', type: 'time', value: initial.endTime });
    const startDateInput = el('input', { id: 'rt-sdate', type: 'date', value: initial.startDate });
    const endDateInput = el('input', { id: 'rt-edate', type: 'date', value: initial.endDate });
    const errorEl = el('p', { class: 'form-error', role: 'alert', hidden: true });

    let recurrence = initial.recurrence;
    const selectedDays = new Set(initial.daysOfWeek);

    const daysField = el('div', { class: 'field', hidden: recurrence !== 'specific' }, [
      el('span', { class: 'field__label', text: 'Days of the week' }),
      el('div', { class: 'day-picker', role: 'group', 'aria-label': 'Days of the week' }, WEEKDAYS.map((label, idx) => {
        const cb = el('input', {
          type: 'checkbox',
          checked: selectedDays.has(idx),
          on: {
            change: () => {
              if (cb.checked) selectedDays.add(idx);
              else selectedDays.delete(idx);
            },
          },
        });
        return el('label', { class: 'day-pill' }, [cb, el('span', { text: label })]);
      })),
    ]);

    const recOption = (value, label) => {
      const radio = el('input', {
        type: 'radio',
        name: 'rt-recurrence',
        value,
        checked: recurrence === value,
        on: {
          change: () => {
            recurrence = value;
            daysField.hidden = recurrence !== 'specific';
          },
        },
      });
      return el('label', { class: 'mode-toggle__opt' }, [radio, el('span', { text: label })]);
    };

    const form = el('form', {
      class: 'modal__form',
      novalidate: true,
      on: {
        submit: (e) => {
          e.preventDefault();
          const title = titleInput.value.trim();
          const startTime = startTimeInput.value;
          const endTime = endTimeInput.value;
          const startDate = startDateInput.value;
          const endDate = endDateInput.value;
          const daysOfWeek = [...selectedDays].sort((a, b) => a - b);

          let msg = null;
          if (!title) msg = 'Title is required.';
          else if (!startTime) msg = 'Start time is required.';
          else if (validateTimeRange(startTime, endTime)) msg = validateTimeRange(startTime, endTime);
          else if (recurrence === 'specific' && !daysOfWeek.length) msg = 'Select at least one day of the week.';
          else if (!startDate) msg = 'Start date is required.';
          else if (validateDateRange(startDate, endDate)) msg = validateDateRange(startDate, endDate);

          if (msg) {
            errorEl.textContent = msg;
            errorEl.hidden = false;
            return;
          }
          finish({ title, startTime, endTime, recurrence, daysOfWeek, startDate, endDate });
        },
      },
    }, [
      el('div', { class: 'field' }, [
        el('label', { class: 'field__label', for: 'rt-title', text: 'Title' }),
        titleInput,
      ]),
      el('div', { class: 'field-row' }, [
        el('div', { class: 'field' }, [
          el('label', { class: 'field__label', for: 'rt-start', text: 'Start time' }),
          startTimeInput,
        ]),
        el('div', { class: 'field' }, [
          el('label', { class: 'field__label', for: 'rt-end', text: 'End time (optional)' }),
          endTimeInput,
        ]),
      ]),
      el('div', { class: 'field' }, [
        el('span', { class: 'field__label', text: 'Recurrence' }),
        el('div', { class: 'mode-toggle', role: 'radiogroup', 'aria-label': 'Recurrence' }, [
          recOption('daily', 'Daily'),
          recOption('specific', 'Specific Days'),
        ]),
      ]),
      daysField,
      el('div', { class: 'field-row' }, [
        el('div', { class: 'field' }, [
          el('label', { class: 'field__label', for: 'rt-sdate', text: 'Start date' }),
          startDateInput,
        ]),
        el('div', { class: 'field' }, [
          el('label', { class: 'field__label', for: 'rt-edate', text: 'End date (optional)' }),
          endDateInput,
        ]),
      ]),
      errorEl,
      el('div', { class: 'modal__actions' }, [
        el('button', { type: 'button', class: 'btn', text: 'Cancel', on: { click: () => finish(null) } }),
        el('button', { type: 'submit', class: 'btn btn--primary', text: isNew ? 'Add routine' : 'Save changes' }),
      ]),
    ]);

    return el('div', { class: 'modal__inner' }, [
      el('h2', { class: 'modal__title', id: 'modal-title', text: isNew ? 'New routine' : 'Edit routine' }),
      form,
    ]);
  });

  if (!values) return;

  await mutate(() => saveRecord(STORES.ROUTINES, {
    ...(routine || {}),
    title: values.title,
    startTime: values.startTime,
    endTime: values.endTime || null,
    recurrence: values.recurrence,
    daysOfWeek: values.recurrence === 'specific' ? values.daysOfWeek : [],
    startDate: values.startDate,
    endDate: values.endDate || null,
  }));
}

async function deleteRoutine(routine) {
  const ok = await confirmDialog({
    title: 'Delete routine?',
    message: `“${routine.title}” will be permanently removed.`,
  });
  if (ok) await mutate(() => removeRecord(STORES.ROUTINES, routine.id));
}

/* ---------- Projects ---------- */
async function openProjectForm(project) {
  const isNew = !project;
  const values = await openForm({
    title: isNew ? 'New project' : 'Edit project',
    submitLabel: isNew ? 'Create project' : 'Save changes',
    fields: [
      { name: 'name', label: 'Project name', type: 'text', required: true, placeholder: 'e.g. Website Redesign' },
      { name: 'description', label: 'Description', type: 'textarea', placeholder: 'What is this project about?' },
      { name: 'status', label: 'Status', type: 'select', options: PROJECT_STATUSES },
    ],
    values: project || { name: '', description: '', status: 'active' },
  });
  if (!values) return;

  await mutate(() => saveRecord(STORES.PROJECTS, {
    ...(project || {}),
    name: values.name.trim(),
    description: values.description.trim(),
    status: values.status,
  }));
}

function setProjectStatus(project, status) {
  return mutate(() => saveRecord(STORES.PROJECTS, { ...project, status }));
}

async function deleteProject(project) {
  const { total, tasks } = projectStats(project.id);
  const ok = await confirmDialog({
    title: 'Delete project?',
    message: total
      ? `“${project.name}” and its ${total} task${total === 1 ? '' : 's'} will be permanently removed.`
      : `“${project.name}” will be permanently removed.`,
    confirmLabel: 'Delete project',
  });
  if (!ok) return;
  await mutate(async () => {
    if (tasks.length) await db.deleteMany(STORES.TASKS, tasks.map((t) => t.id));
    await db.delete(STORES.PROJECTS, project.id);
    for (const t of tasks) syncDeleteBg(STORES.TASKS, t.id);
    syncDeleteBg(STORES.PROJECTS, project.id);
  });
}

/* ==========================================================================
   Shared row renderers & expandable notes
   ========================================================================== */
const URL_RE = /https?:\/\/[^\s<>"]+/g;

/** Safely turn plain-text notes into DOM nodes with clickable http(s) links. */
function renderNotesContent(text) {
  const frag = document.createDocumentFragment();
  let lastIndex = 0;
  for (const match of text.matchAll(URL_RE)) {
    let url = match[0];
    const start = match.index;
    let trailing = '';
    while (url.length > 0 && /[.,;:!?)]$/.test(url)) {
      if (url.endsWith(')') && (url.match(/\(/g)?.length || 0) >= (url.match(/\)/g)?.length || 0)) break;
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    if (start > lastIndex) frag.append(document.createTextNode(text.slice(lastIndex, start)));
    if (url) {
      frag.append(el('a', {
        class: 'notes-link',
        href: url,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: url,
        on: { click: (e) => e.stopPropagation() },
      }));
    }
    if (trailing) frag.append(document.createTextNode(trailing));
    lastIndex = start + match[0].length;
  }
  if (lastIndex < text.length) frag.append(document.createTextNode(text.slice(lastIndex)));
  return frag;
}

function buildNotesDrawer(notesText, isOpen) {
  return el('div', {
    class: 'notes-drawer',
    hidden: !isOpen,
    on: { click: (e) => e.stopPropagation() },
  }, renderNotesContent(notesText));
}

function taskRow(task, { today, showProject = true, scope = 'priority' }) {
  const done = task.status === 'done';
  const justDone = done && state.justCompleted.has(task.id);
  const project = showProject ? projectById(task.projectId) : null;
  const notesText = (task.notes || '').trim();
  const hasNotes = Boolean(notesText);
  const expandKey = `${scope}:${task.id}`;
  const isOpen = hasNotes && state.expandedNotes.has(expandKey);

  const meta = [];
  if (project) meta.push(el('span', { class: 'tag tag--neutral', text: project.name }));
  if (task.startTime) {
    meta.push(el('span', { class: 'task__date', text: formatTimeRange(task.startTime, task.endTime) }));
  }
  if (task.dueDate && task.dueDate !== today) {
    const overdue = !done && task.dueDate < today;
    meta.push(el('span', {
      class: `task__date${overdue ? ' is-overdue' : ''}`,
      text: `${overdue ? 'Overdue · ' : 'Due '}${formatShortDate(task.dueDate)}`,
    }));
  }
  if (isBlackoutDate(task.dueDate)) meta.push(el('span', { class: 'tag tag--blackout', text: 'Blackout' }));
  meta.push(priorityTag(task.priority));

  const drawer = hasNotes ? buildNotesDrawer(notesText, isOpen) : null;
  const chevron = hasNotes
    ? el('button', {
      type: 'button',
      class: 'notes-chevron',
      'aria-label': `Toggle notes for “${task.title}”`,
      'aria-expanded': String(isOpen),
      text: '▾',
    })
    : null;

  const li = el('li', {
    class: `task${done ? ' task--done' : ''}${justDone ? ' task--just-done' : ''}${hasNotes ? ' task--has-notes' : ''}${isOpen ? ' is-expanded' : ''}`,
  });

  const toggleDrawer = () => {
    if (!hasNotes) return;
    const nextOpen = !state.expandedNotes.has(expandKey);
    if (nextOpen) state.expandedNotes.add(expandKey);
    else state.expandedNotes.delete(expandKey);
    drawer.hidden = !nextOpen;
    li.classList.toggle('is-expanded', nextOpen);
    chevron.setAttribute('aria-expanded', String(nextOpen));
  };

  if (chevron) {
    chevron.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleDrawer();
    });
  }

  const titleWrap = el('span', { class: 'task-title-wrap' }, [
    el('span', { class: 'task__title', text: task.title }),
    el('span', { html: ICONS.pencilStrike }).firstElementChild,
  ]);

  const row = el('div', {
    class: 'task__row',
    on: hasNotes ? { click: () => toggleDrawer() } : {},
  }, [
    el('input', {
      type: 'checkbox',
      class: 'checkbox',
      checked: done,
      'aria-label': `Mark “${task.title}” as ${done ? 'not done' : 'done'}`,
      on: {
        click: (e) => e.stopPropagation(),
        change: () => toggleTask(task),
      },
    }),
    el('div', { class: 'task__main' }, [
      titleWrap,
      el('div', { class: 'task__meta' }, meta),
    ]),
    chevron,
    el('div', { class: 'row-actions', on: { click: (e) => e.stopPropagation() } }, [
      iconButton('edit', `Edit “${task.title}”`, (e) => { e.stopPropagation(); openTaskForm(task); }),
      iconButton('trash', `Delete “${task.title}”`, (e) => { e.stopPropagation(); deleteTask(task); }, { danger: true }),
    ]),
  ]);

  li.append(row);
  if (drawer) li.append(drawer);
  return li;
}

/* ==========================================================================
   Today view
   ========================================================================== */
function prioritiesCard(today) {
  const { current, later } = todayPriorities(today);
  const doneCount = current.filter((t) => t.status === 'done').length;

  const body = [];
  if (current.length) body.push(el('ul', { class: 'task-list' }, current.map((t) => taskRow(t, { today }))));
  else body.push(emptyState('Nothing on your list yet — add your first priority.'));

  if (later.length) {
    body.push(el('div', { class: 'sublist' }, [
      el('p', { class: 'sublist__label', text: `Coming up · ${later.length}` }),
      el('ul', { class: 'task-list task-list--compact' }, later.map((t) => taskRow(t, { today }))),
    ]));
  }

  return card({
    title: 'Top Priorities',
    meta: current.length ? `${doneCount} of ${current.length} done` : null,
    span: 'span-2',
    actions: [addButton('Add Priority', () => openTaskForm(null))],
    body,
  });
}

function quickAddCard(today) {
  const input = el('input', {
    id: 'quick-add-input',
    type: 'text',
    class: 'input',
    placeholder: 'Add a task to Today…',
    'aria-label': 'Quick add a task to Today',
    autocomplete: 'off',
    maxlength: '200',
  });
  const form = el('form', {
    class: 'quick-add',
    on: {
      submit: async (e) => {
        e.preventDefault();
        const title = input.value.trim();
        if (!title) { input.focus(); return; }
        await quickAdd(title);
        document.getElementById('quick-add-input')?.focus();
      },
    },
  }, [input, el('button', { type: 'submit', class: 'btn btn--primary', text: 'Add' })]);

  const { current } = todayPriorities(today);
  const done = current.filter((t) => t.status === 'done').length;
  const pct = current.length ? Math.round((done / current.length) * 100) : 0;

  return card({
    title: 'Quick Add',
    meta: 'Press Enter',
    body: [
      form,
      el('p', { class: 'card__hint', text: 'Adds a Medium-priority task to today’s list.' }),
      el('div', { class: 'today-progress' }, [
        el('div', { class: 'progress-row' }, [
          el('span', { text: 'Today’s progress' }),
          el('span', { class: 'progress-row__value', text: current.length ? `${pct}%` : '—' }),
        ]),
        progressBar(pct, 'Today’s progress'),
      ]),
    ],
  });
}

function scheduleCard(today) {
  const now = nowHHMM();
  const items = todayScheduleItems(today);

  const body = items.length
    ? el('ul', { class: 'timeline' }, items.map(({ kind, record }) => {
      const hasRange = Boolean(record.startTime && record.endTime);
      const isNow = hasRange
        ? record.startTime <= now && now < record.endTime
        : Boolean(record.startTime && record.startTime === now);
      const isPast = hasRange ? record.endTime <= now : false;
      const project = projectById(record.projectId);

      if (kind === 'task') {
        const done = record.status === 'done';
        const notesText = (record.notes || '').trim();
        const hasNotes = Boolean(notesText);
        const expandKey = `schedule:${record.id}`;
        const isOpen = hasNotes && state.expandedNotes.has(expandKey);
        const drawer = hasNotes ? buildNotesDrawer(notesText, isOpen) : null;
        const chevron = hasNotes
          ? el('button', {
            type: 'button',
            class: 'notes-chevron',
            'aria-label': `Toggle notes for “${record.title}”`,
            'aria-expanded': String(isOpen),
            text: '▾',
          })
          : null;

        const li = el('li', {
          class: `block block--task${done ? ' block--done' : ''}${!done && isNow ? ' is-now' : ''}${!done && isPast ? ' is-past' : ''}${hasNotes ? ' block--has-notes' : ''}${isOpen ? ' is-expanded' : ''}`,
        });

        const toggleDrawer = () => {
          if (!hasNotes) return;
          const nextOpen = !state.expandedNotes.has(expandKey);
          if (nextOpen) state.expandedNotes.add(expandKey);
          else state.expandedNotes.delete(expandKey);
          drawer.hidden = !nextOpen;
          li.classList.toggle('is-expanded', nextOpen);
          chevron.setAttribute('aria-expanded', String(nextOpen));
        };

        if (chevron) {
          chevron.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleDrawer();
          });
        }

        const row = el('div', {
          class: 'block__row',
          on: hasNotes ? { click: () => toggleDrawer() } : {},
        }, [
          el('span', { class: 'block__time', text: formatTimeRange(record.startTime, record.endTime) }),
          el('div', { class: 'block__main' }, [
            el('input', {
              type: 'checkbox',
              class: 'checkbox',
              checked: done,
              'aria-label': `Mark “${record.title}” as ${done ? 'not done' : 'done'}`,
              on: {
                click: (e) => e.stopPropagation(),
                change: () => toggleTask(record),
              },
            }),
            el('span', { class: 'block__title', text: record.title }),
            priorityTag(record.priority),
            project ? el('span', { class: 'tag tag--neutral', text: project.name }) : null,
            !done && isNow ? el('span', { class: 'tag tag--high block__now', text: 'Now' }) : null,
          ]),
          el('div', { class: 'block__end', on: { click: (e) => e.stopPropagation() } }, [
            chevron,
            el('div', { class: 'row-actions' }, [
              iconButton('edit', `Edit “${record.title}”`, (e) => { e.stopPropagation(); openTaskForm(record); }),
              iconButton('trash', `Delete “${record.title}”`, (e) => { e.stopPropagation(); deleteTask(record); }, { danger: true }),
            ]),
          ]),
        ]);

        li.append(row);
        if (drawer) li.append(drawer);
        return li;
      }

      if (kind === 'routine') {
        return el('li', { class: `block block--routine${isNow ? ' is-now' : ''}${isPast ? ' is-past' : ''}` }, [
          el('span', { class: 'block__time', text: formatTimeRange(record.startTime, record.endTime) }),
          el('div', { class: 'block__main' }, [
            el('span', { class: 'block__title', text: record.title }),
            el('span', { class: 'tag tag--neutral', text: 'Routine' }),
            isNow ? el('span', { class: 'tag tag--high block__now', text: 'Now' }) : null,
          ]),
        ]);
      }

      return el('li', { class: `block${isNow ? ' is-now' : ''}${isPast ? ' is-past' : ''}` }, [
        el('span', { class: 'block__time', text: formatTimeRange(record.startTime, record.endTime) }),
        el('div', { class: 'block__main' }, [
          el('span', { class: 'block__title', text: record.title }),
          project ? el('span', { class: 'tag tag--neutral', text: project.name }) : null,
          isNow ? el('span', { class: 'tag tag--high block__now', text: 'Now' }) : null,
        ]),
        el('div', { class: 'row-actions' }, [
          iconButton('edit', `Edit “${record.title}”`, () => openEventForm(record, { defaultDate: today, requireTimes: true })),
          iconButton('trash', `Delete “${record.title}”`, () => deleteEvent(record), { danger: true }),
        ]),
      ]);
    }))
    : emptyState('Nothing scheduled yet — add your first time block.');

  return card({
    title: 'Today’s Schedule',
    meta: items.length ? `${items.length} item${items.length === 1 ? '' : 's'}` : null,
    span: 'span-2',
    actions: [addButton('Add Time Block', () => openEventForm(null, { defaultDate: today, requireTimes: true }))],
    body,
  });
}

function upcomingCard(today) {
  const items = upcomingItems(today);

  const body = items.length
    ? el('ul', { class: 'upcoming-list' }, items.map(({ kind, date, startTime, endTime, record }) => {
      const done = kind === 'task' && record.status === 'done';
      const project = projectById(record.projectId);
      const blackout = record.type === 'blackout' || isBlackoutDate(date);

      const meta = [];
      if (startTime) meta.push(el('span', { text: formatTimeRange(startTime, endTime) }));
      else meta.push(el('span', { text: kind === 'event' ? 'All day' : 'Task due' }));
      if (kind === 'task') meta.push(priorityTag(record.priority));
      if (kind === 'event' && record.type === 'blackout') meta.push(el('span', { class: 'tag tag--blackout', text: 'Blackout' }));
      if (project) meta.push(el('span', { class: 'tag tag--neutral', text: project.name }));

      return el('li', { class: `upcoming-item${done ? ' upcoming-item--done' : ''}` }, [
        el('div', { class: 'upcoming-item__left' }, [
          el('span', { class: 'upcoming-item__title', text: record.title }),
          el('div', { class: 'upcoming-item__meta' }, meta),
        ]),
        el('span', {
          class: `upcoming-item__date${blackout ? ' upcoming-item__date--blackout' : ''}`,
          text: formatShortDate(date),
        }),
      ]);
    }))
    : emptyState('Nothing coming up in the next 7 days.');

  return card({
    title: 'Upcoming Events',
    meta: 'Next 7 days',
    actions: [el('a', { class: 'btn btn--small btn--ghost', href: '#calendar', text: 'Calendar' })],
    body,
  });
}

function projectsSnapshotCard() {
  const active = sortedProjects().filter((p) => p.status === 'active');
  const body = active.length
    ? el('div', { class: 'snapshot' }, active.map((p) => {
      const { pct, total } = projectStats(p.id);
      return el('div', { class: 'snapshot__item' }, [
        el('div', { class: 'progress-row' }, [
          el('span', { class: 'snapshot__name', text: p.name, title: p.name }),
          el('span', { class: 'progress-row__value', text: total ? `${pct}%` : 'No tasks' }),
        ]),
        progressBar(pct, `${p.name} progress`),
      ]);
    }))
    : emptyState('No active projects yet — create one in the Projects tab.',
      el('a', { class: 'btn btn--small', href: '#projects', text: 'Go to Projects' }));

  return card({
    title: 'Active Projects',
    meta: active.length ? `${active.length} active` : null,
    span: 'span-3',
    actions: active.length ? [el('a', { class: 'btn btn--small btn--ghost', href: '#projects', text: 'View all' })] : null,
    body,
  });
}

function renderRolloverBanner(today) {
  const slot = $('[data-rollover-banner]');
  const overdue = rolloverTasks(today);
  if (!overdue.length) {
    slot.hidden = true;
    slot.replaceChildren();
    return;
  }

  slot.hidden = false;
  slot.replaceChildren(
    el('section', { class: 'rollover', 'aria-label': 'Unfinished tasks from earlier days' }, [
      el('div', { class: 'rollover__header' }, [
        el('div', {}, [
          el('p', { class: 'rollover__eyebrow', text: `${overdue.length} unfinished task${overdue.length === 1 ? '' : 's'}` }),
          el('p', { class: 'rollover__prompt', text: 'These tasks were unfinished yesterday. Move them to today?' }),
        ]),
        el('div', { class: 'rollover__bulk' }, [
          el('button', {
            type: 'button',
            class: 'btn btn--small btn--primary',
            text: 'Accept All',
            on: { click: () => acceptRollover(overdue, today) },
          }),
          el('button', {
            type: 'button',
            class: 'btn btn--small',
            text: 'Dismiss All',
            on: { click: () => dismissRollover(overdue, today) },
          }),
        ]),
      ]),
      el('ul', { class: 'rollover__list' }, overdue.map((task) => el('li', { class: 'rollover__item' }, [
        el('div', { class: 'rollover__info' }, [
          el('span', { class: 'rollover__title', text: task.title }),
          priorityTag(task.priority),
          el('span', { class: 'task__date is-overdue', text: `Due ${formatShortDate(task.dueDate)}` }),
        ]),
        el('div', { class: 'rollover__actions' }, [
          el('button', {
            type: 'button',
            class: 'btn btn--small btn--primary',
            text: 'Accept',
            on: { click: () => acceptRollover([task], today) },
          }),
          el('button', {
            type: 'button',
            class: 'btn btn--small',
            text: 'Dismiss',
            on: { click: () => dismissRollover([task], today) },
          }),
        ]),
      ]))),
    ]),
  );
}

function renderToday() {
  const now = new Date();
  const today = toISODate(now);

  $('[data-today-date]').textContent = formatHeaderDate(now);
  $('[data-greeting]').textContent = `${greeting(now.getHours())}.`;

  const blackoutToday = blackoutEventsForDate(today);
  const blackoutNote = $('[data-today-blackout]');
  blackoutNote.hidden = !blackoutToday.length;
  blackoutNote.textContent = blackoutToday.length
    ? `Blackout day: ${blackoutToday.map((e) => e.title).join(', ')}.`
    : '';

  renderRolloverBanner(today);

  $('[data-view-body="today"]').replaceChildren(
    prioritiesCard(today),
    quickAddCard(today),
    scheduleCard(today),
    upcomingCard(today),
    projectsSnapshotCard(),
  );
}

/* ==========================================================================
   Projects view
   ========================================================================== */
function projectCard(project, today) {
  const { tasks, done, total, pct } = projectStats(project.id);

  const statusSelect = el('select', {
    class: `status-select status--${project.status}`,
    'aria-label': `Status for ${project.name}`,
    on: { change: (e) => setProjectStatus(project, e.target.value) },
  }, PROJECT_STATUSES.map((s) => el('option', { value: s.value, text: s.label })));
  statusSelect.value = project.status;

  return el('article', {
    class: `card project-card${project.status === 'archived' ? ' is-muted' : ''}`,
    'data-status': project.status,
  }, [
    el('div', { class: 'card__header' }, [
      el('h2', { class: 'card__title', text: project.name }),
      el('div', { class: 'card__actions' }, [
        iconButton('edit', `Edit project “${project.name}”`, () => openProjectForm(project)),
        iconButton('trash', `Delete project “${project.name}”`, () => deleteProject(project), { danger: true }),
      ]),
    ]),
    el('div', { class: 'project-card__status' }, statusSelect),
    project.description ? el('p', { class: 'card__body', text: project.description }) : null,
    el('div', {}, [
      el('div', { class: 'progress-row' }, [
        el('span', { text: total ? `${done} of ${total} tasks done` : 'No tasks yet' }),
        el('span', { class: 'progress-row__value', text: `${pct}%` }),
      ]),
      progressBar(pct, `${project.name} progress`),
    ]),
    tasks.length
      ? el('ul', { class: 'task-list task-list--compact' }, tasks.map((t) => taskRow(t, { today, showProject: false, scope: `project-${project.id}` })))
      : emptyState('No tasks yet — add the first one.'),
    el('div', { class: 'card__footer' }, [
      addButton('Add Task', () => openTaskForm(null, { lockedProject: project, isTodayPriority: false, dueDate: '' })),
    ]),
  ]);
}

function renderProjects() {
  const projects = sortedProjects();
  const active = projects.filter((p) => p.status === 'active').length;
  $('[data-projects-summary]').textContent = projects.length
    ? `${projects.length} project${projects.length === 1 ? '' : 's'} · ${active} active`
    : 'Your work';

  const body = $('[data-view-body="projects"]');
  if (!projects.length) {
    body.replaceChildren(card({
      title: 'No projects yet',
      span: 'span-3',
      body: emptyState('Create your first project to start tracking progress.',
        addButton('New Project', () => openProjectForm(null), { primary: true })),
    }));
    return;
  }
  const today = toISODate();
  body.replaceChildren(...projects.map((p) => projectCard(p, today)));
}

/* ==========================================================================
   Routine view
   ========================================================================== */
function formatRecurrence(routine) {
  if (routine.recurrence === 'daily') return 'Daily';
  const days = Array.isArray(routine.daysOfWeek)
    ? routine.daysOfWeek.map((d) => WEEKDAYS[d]).filter(Boolean)
    : [];
  return days.length ? days.join(' · ') : 'Custom';
}

function formatRoutineDuration(routine) {
  const start = routine.startDate ? formatShortDate(routine.startDate) : '';
  if (routine.endDate) return `${start} → ${formatShortDate(routine.endDate)}`;
  return start ? `From ${start} · Ongoing` : 'Ongoing';
}

function routineCard(routine) {
  return el('article', { class: 'card routine-card' }, [
    el('div', { class: 'card__header' }, [
      el('h2', { class: 'card__title', text: routine.title }),
      el('div', { class: 'card__actions' }, [
        iconButton('edit', `Edit routine “${routine.title}”`, () => openRoutineForm(routine)),
        iconButton('trash', `Delete routine “${routine.title}”`, () => deleteRoutine(routine), { danger: true }),
      ]),
    ]),
    el('div', { class: 'routine-card__badges' }, [
      el('span', { class: 'routine-card__time', text: formatTimeRange(routine.startTime, routine.endTime) }),
      el('span', { class: 'tag tag--medium', text: formatRecurrence(routine) }),
    ]),
    el('p', { class: 'routine-card__duration', text: formatRoutineDuration(routine) }),
  ]);
}

function renderRoutine() {
  const routines = [...state.routines].sort(byTimeOrder);
  $('[data-routine-summary]').textContent = routines.length
    ? `${routines.length} routine${routines.length === 1 ? '' : 's'}`
    : 'Recurring rhythm';

  const body = $('[data-view-body="routine"]');
  if (!routines.length) {
    body.replaceChildren(card({
      title: 'No routines yet',
      span: 'span-3',
      body: emptyState('Add a daily or weekly routine to have it automatically appear in Today’s Schedule.',
        addButton('New Routine', () => openRoutineForm(null), { primary: true })),
    }));
    return;
  }
  body.replaceChildren(...routines.map(routineCard));
}

/* ==========================================================================
   Calendar view & Day Detail Modal
   ========================================================================== */
function openDayModal(iso) {
  const blackout = isBlackoutDate(iso);

  presentModal((finish) => {
    const items = itemsForDate(iso);

    const listEl = items.length
      ? el('ul', { class: 'day-list' }, items.map(({ kind, record }) => {
        const project = projectById(record.projectId);
        if (kind === 'task') {
          const done = record.status === 'done';
          const checkId = `day-task-${record.id}`;
          return el('li', { class: `day-item${done ? ' day-item--done' : ''}` }, [
            el('input', {
              type: 'checkbox',
              class: 'checkbox',
              id: checkId,
              checked: done,
              'aria-label': `Mark “${record.title}” as ${done ? 'not done' : 'done'}`,
              on: {
                change: async () => {
                  await toggleTask(record);
                  finish(null, { keepOpen: true });
                  openDayModal(iso);
                },
              },
            }),
            el('div', { class: 'day-item__main' }, [
              el('label', { class: 'day-item__title', for: checkId, text: record.title }),
              el('div', { class: 'day-item__meta' }, [
                el('span', { text: record.startTime ? formatTimeRange(record.startTime, record.endTime) : 'Task due' }),
                priorityTag(record.priority),
                project ? el('span', { class: 'tag tag--neutral', text: project.name }) : null,
              ]),
            ]),
            el('div', { class: 'row-actions' }, [
              iconButton('edit', `Edit “${record.title}”`, async (e) => {
                e.preventDefault();
                e.stopPropagation();
                const target = state.tasks.find((t) => t.id === e.currentTarget.dataset.id) || record;
                finish(null, { keepOpen: true });
                await openTaskForm(target);
                openDayModal(iso);
              }, { dataId: record.id }),
              iconButton('trash', `Delete “${record.title}”`, async (e) => {
                e.preventDefault();
                e.stopPropagation();
                const target = state.tasks.find((t) => t.id === e.currentTarget.dataset.id) || record;
                finish(null, { keepOpen: true });
                await deleteTask(target);
                openDayModal(iso);
              }, { danger: true, dataId: record.id }),
            ]),
          ]);
        }

        const isBlackoutEv = record.type === 'blackout';
        const isMultiDay = Boolean(record.endDate && record.endDate > record.date);
        return el('li', { class: 'day-item' }, [
          el('div', { class: 'day-item__main' }, [
            el('span', { class: 'day-item__title', text: record.title }),
            el('div', { class: 'day-item__meta' }, [
              el('span', { text: formatTimeRange(record.startTime, record.endTime) }),
              isMultiDay ? el('span', { text: `${formatShortDate(record.date)} – ${formatShortDate(record.endDate)}` }) : null,
              el('span', { class: `tag ${isBlackoutEv ? 'tag--blackout' : 'tag--low'}`, text: isBlackoutEv ? 'Blackout' : 'Event' }),
              project ? el('span', { class: 'tag tag--neutral', text: project.name }) : null,
            ]),
          ]),
          el('div', { class: 'row-actions' }, [
            iconButton('edit', `Edit “${record.title}”`, async (e) => {
              e.preventDefault();
              e.stopPropagation();
              const target = state.events.find((ev) => ev.id === e.currentTarget.dataset.id) || record;
              finish(null, { keepOpen: true });
              await openEventForm(target, { defaultDate: iso });
              openDayModal(iso);
            }, { dataId: record.id }),
            iconButton('trash', `Delete “${record.title}”`, async (e) => {
              e.preventDefault();
              e.stopPropagation();
              const target = state.events.find((ev) => ev.id === e.currentTarget.dataset.id) || record;
              finish(null, { keepOpen: true });
              await deleteEvent(target);
              openDayModal(iso);
            }, { danger: true, dataId: record.id }),
          ]),
        ]);
      }))
      : emptyState('Nothing scheduled for this day yet.');

    // Inline Add Event form
    const titleInput = el('input', { id: 'day-ev-title', type: 'text', placeholder: 'e.g. Team check-in', autocomplete: 'off', maxlength: '200' });
    const endDateInput = el('input', { id: 'day-ev-enddate', type: 'date', min: iso });
    const startInput = el('input', { id: 'day-ev-start', type: 'time' });
    const endInput = el('input', { id: 'day-ev-end', type: 'time' });
    const projSelect = el('select', { id: 'day-ev-proj' }, projectOptions().map((o) => el('option', { value: o.value, text: o.label })));
    const blackoutInput = el('input', { id: 'day-ev-blackout', type: 'checkbox', class: 'checkbox' });
    const errEl = el('p', { class: 'form-error', role: 'alert', hidden: true });

    const addForm = el('form', {
      class: 'modal__form',
      novalidate: true,
      on: {
        submit: async (e) => {
          e.preventDefault();
          const title = titleInput.value.trim();
          const err = !title
            ? 'Event title is required.'
            : (validateDateRange(iso, endDateInput.value) || validateTimeRange(startInput.value, endInput.value));
          if (err) {
            errEl.textContent = err;
            errEl.hidden = false;
            (!title ? titleInput : (validateDateRange(iso, endDateInput.value) ? endDateInput : startInput)).focus();
            return;
          }
          const endDate = endDateInput.value && endDateInput.value !== iso ? endDateInput.value : null;
          await mutate(() => saveRecord(STORES.EVENTS, {
            title,
            date: iso,
            endDate,
            startTime: startInput.value || null,
            endTime: endInput.value || null,
            type: blackoutInput.checked ? 'blackout' : 'event',
            projectId: projSelect.value || null,
          }));
          finish(null, { keepOpen: true });
          openDayModal(iso);
        },
      },
    }, [
      el('div', { class: 'field' }, [
        el('label', { class: 'field__label', for: 'day-ev-title', text: 'Event title' }),
        titleInput,
      ]),
      el('div', { class: 'field' }, [
        el('label', { class: 'field__label', for: 'day-ev-enddate', text: 'End date (optional, for multi-day)' }),
        endDateInput,
      ]),
      el('div', { class: 'field-row' }, [
        el('div', { class: 'field' }, [
          el('label', { class: 'field__label', for: 'day-ev-start', text: 'Start time (optional)' }),
          startInput,
        ]),
        el('div', { class: 'field' }, [
          el('label', { class: 'field__label', for: 'day-ev-end', text: 'End time (optional)' }),
          endInput,
        ]),
      ]),
      el('div', { class: 'field' }, [
        el('label', { class: 'field__label', for: 'day-ev-proj', text: 'Project (optional)' }),
        projSelect,
      ]),
      el('label', { class: 'field field--check' }, [
        blackoutInput,
        el('span', { text: 'Mark as Blackout Day' }),
      ]),
      errEl,
      el('div', { class: 'modal__actions' }, [
        el('button', { type: 'button', class: 'btn', text: 'Close', on: { click: () => finish(null) } }),
        el('button', { type: 'submit', class: 'btn btn--primary', text: 'Add Event' }),
      ]),
    ]);

    return el('div', { class: 'modal__inner' }, [
      el('div', { class: 'modal__header' }, [
        el('div', {}, [
          blackout ? el('p', { class: 'modal__eyebrow', text: 'Blackout day' }) : null,
          el('h2', { class: 'modal__title', id: 'modal-title', text: formatFullDate(iso) }),
        ]),
        iconButton('close', 'Close dialog', () => finish(null)),
      ]),
      el('div', { class: 'modal__section' }, [
        el('h3', { class: 'modal__section-title', text: items.length ? `Scheduled (${items.length})` : 'Scheduled' }),
        listEl,
      ]),
      el('div', { class: 'modal__section' }, [
        el('h3', { class: 'modal__section-title', text: 'Add event to this day' }),
        addForm,
      ]),
    ]);
  }, { wide: true });
}

function renderCalendar() {
  const today = toISODate();
  const year = state.calYear;
  const month = state.calMonth;
  const monthLabel = new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  $('[data-cal-title]').textContent = monthLabel;

  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < firstDayOfWeek; i += 1) {
    cells.push(el('div', { class: 'cal-cell cal-cell--empty', 'aria-hidden': 'true' }));
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = `${year}-${pad(month + 1)}-${pad(day)}`;
    const blackout = isBlackoutDate(iso);
    const isToday = iso === today;
    const items = itemsForDate(iso);

    const visibleChips = items.slice(0, 3).map(({ kind, record }) => {
      const done = kind === 'task' && record.status === 'done';
      const cls = done
        ? 'cal-chip cal-chip--done'
        : (kind === 'event' ? 'cal-chip cal-chip--event' : 'cal-chip cal-chip--task');
      const prefix = record.startTime ? `${formatTime(record.startTime)} ` : '';
      return el('span', { class: cls, text: `${prefix}${record.title}`, title: record.title });
    });
    if (items.length > 3) {
      visibleChips.push(el('span', { class: 'cal-more', text: `+${items.length - 3} more` }));
    }

    const mobileDots = items.slice(0, 4).map(({ kind, record }) => {
      const dotCls = kind === 'event' && record.type === 'blackout'
        ? 'cal-dot--blackout'
        : (kind === 'event' ? 'cal-dot--event' : 'cal-dot--task');
      return el('span', { class: `cal-dot ${dotCls}` });
    });

    const labelParts = [formatFullDate(iso)];
    if (blackout) labelParts.push('Blackout day');
    if (items.length) labelParts.push(`${items.length} item${items.length === 1 ? '' : 's'}`);

    cells.push(el('button', {
      type: 'button',
      class: `cal-cell${isToday ? ' cal-cell--today' : ''}${blackout ? ' cal-cell--blackout' : ''}`,
      'aria-label': labelParts.join(', '),
      on: { click: () => openDayModal(iso) },
    }, [
      el('div', { class: 'cal-cell__head' }, [
        el('span', { class: 'cal-cell__num', text: String(day) }),
      ]),
      blackout ? el('span', { class: 'cal-blackout-tag', text: 'Blackout' }) : null,
      items.length ? el('div', { class: 'cal-items' }, visibleChips) : null,
      items.length ? el('div', { class: 'cal-dots', 'aria-hidden': 'true' }, mobileDots) : null,
    ]));
  }

  $('[data-view-body="calendar"]').replaceChildren(
    el('article', { class: 'card span-3 cal-card' }, [
      el('div', { class: 'cal-weekdays', 'aria-hidden': 'true' }, WEEKDAYS.map((w) => el('span', { class: 'cal-weekday', text: w }))),
      el('div', { class: 'cal-grid' }, cells),
    ]),
  );
}

/* ==========================================================================
   Settings Modal — JSON Export / Import + Future Cloud Sync
   ========================================================================== */
function openSettingsModal() {
  presentModal((finish) => {
    const countsText = () => `${state.tasks.length} tasks · ${state.projects.length} projects · ${state.routines.length} routines · ${state.events.length} events`;
    const countsEl = el('span', { class: 'card__meta', text: countsText() });
    const feedback = el('p', { class: 'settings-feedback', role: 'status', hidden: true });

    const showFeedback = (text, ok) => {
      feedback.textContent = text;
      feedback.className = `settings-feedback ${ok ? 'settings-feedback--ok' : 'settings-feedback--err'}`;
      feedback.hidden = false;
    };

    const handleExport = async () => {
      try {
        const backup = await db.exportAll();
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = el('a', { href: url, download: `personal-dashboard-backup-${toISODate()}.json` });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showFeedback('Backup downloaded.', true);
      } catch (error) {
        console.error('[app] Export failed:', error);
        showFeedback('Export failed. Please try again.', false);
      }
    };

    let importMode = 'replace';
    const modeOption = (value, label) => {
      const radio = el('input', {
        type: 'radio',
        name: 'import-mode',
        value,
        checked: value === importMode,
        on: { change: () => { importMode = value; } },
      });
      return el('label', { class: 'mode-toggle__opt' }, [radio, el('span', { text: label })]);
    };

    const fileInput = el('input', {
      type: 'file',
      class: 'file-input-hidden',
      accept: 'application/json,.json',
      on: {
        change: async () => {
          const file = fileInput.files?.[0];
          fileInput.value = '';
          if (!file) return;
          try {
            const raw = await file.text();
            const parsed = JSON.parse(raw);
            const summary = await db.importAll(parsed, { mode: importMode });
            await loadState();
            render();
            countsEl.textContent = countsText();
            showFeedback(
              `Imported ${summary.tasks} tasks, ${summary.projects} projects, ${summary.routines} routines, ${summary.events} events (${summary.mode}).`,
              true,
            );
          } catch (error) {
            console.error('[app] Import failed:', error);
            showFeedback(error.message || 'Could not import that file.', false);
          }
        },
      },
    });

    return el('div', { class: 'modal__inner' }, [
      el('div', { class: 'modal__header' }, [
        el('div', {}, [
          el('p', { class: 'modal__eyebrow', text: 'Local storage' }),
          el('h2', { class: 'modal__title', id: 'modal-title', text: 'Settings & Backup' }),
        ]),
        iconButton('close', 'Close settings', () => finish(null)),
      ]),

      el('div', { class: 'settings-box' }, [
        el('div', { class: 'settings-box__head' }, [
          el('h3', { class: 'settings-box__title', text: 'Export Data (JSON)' }),
          countsEl,
        ]),
        el('p', { class: 'settings-box__desc', text: 'Download a full snapshot of your tasks, projects, and calendar events.' }),
        el('div', { class: 'import-row' }, [
          el('button', { type: 'button', class: 'btn btn--primary', text: 'Export JSON', on: { click: handleExport } }),
        ]),
      ]),

      el('div', { class: 'settings-box' }, [
        el('h3', { class: 'settings-box__title', text: 'Import Data (JSON)' }),
        el('p', { class: 'settings-box__desc', text: 'Replace overwrites local data; Merge keeps whichever record has the newer updatedAt timestamp.' }),
        el('div', { class: 'mode-toggle', role: 'radiogroup', 'aria-label': 'Import mode' }, [
          modeOption('replace', 'Replace'),
          modeOption('merge', 'Merge'),
        ]),
        el('div', { class: 'import-row' }, [
          fileInput,
          el('button', { type: 'button', class: 'btn', text: 'Choose JSON file…', on: { click: () => fileInput.click() } }),
        ]),
        feedback,
      ]),

      (() => {
        const cfg = sync.getConfig();
        const urlInput = el('input', {
          id: 'sync-url',
          type: 'url',
          placeholder: 'https://your-project.supabase.co',
          autocomplete: 'off',
          value: cfg.url,
        });
        const keyInput = el('input', {
          id: 'sync-key',
          type: 'password',
          placeholder: 'eyJ...',
          autocomplete: 'off',
          value: cfg.anonKey,
        });

        const formatSyncTime = (iso) => new Date(iso).toLocaleString('en-US', {
          month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
        });

        const syncStatus = el('p', {
          class: `settings-feedback${cfg.lastSyncedAt ? ' settings-feedback--ok' : ''}`,
          role: 'status',
          text: !sync.isConfigured()
            ? 'Not configured'
            : (cfg.lastSyncedAt ? `Last synced: ${formatSyncTime(cfg.lastSyncedAt)}` : 'Connected — not synced yet'),
        });

        const setSyncStatus = (text, tone = '') => {
          syncStatus.textContent = text;
          syncStatus.className = `settings-feedback${tone ? ` settings-feedback--${tone}` : ''}`;
        };

        const syncNowBtn = el('button', {
          type: 'button',
          class: 'btn',
          text: 'Sync Now',
          disabled: !sync.isConfigured(),
        });

        const saveBtn = el('button', {
          type: 'button',
          class: 'btn btn--primary',
          text: 'Save & Connect',
        });

        const runSync = async () => {
          syncNowBtn.disabled = true;
          saveBtn.disabled = true;
          setSyncStatus('Syncing…');
          try {
            const res = await sync.syncNow(db);
            await loadState();
            render();
            if (state.ready) refreshDbStatusBadge();
            countsEl.textContent = countsText();
            setSyncStatus(
              `Last synced: ${formatSyncTime(res.lastSyncedAt)} (${res.pushed} pushed, ${res.pulled} pulled${res.deleted ? `, ${res.deleted} deleted` : ''})`,
              'ok',
            );
          } catch (error) {
            console.error('[sync] Sync failed:', error);
            setSyncStatus(error?.message || 'Sync failed — check credentials or connection.', 'err');
          } finally {
            saveBtn.disabled = false;
            syncNowBtn.disabled = !sync.isConfigured();
          }
        };

        saveBtn.addEventListener('click', async () => {
          const url = urlInput.value.trim();
          const anonKey = keyInput.value.trim();
          try {
            sync.saveConfig({ url, anonKey });
          } catch (error) {
            setSyncStatus(error?.message || 'Invalid Supabase URL.', 'err');
            return;
          }
          if (state.ready) refreshDbStatusBadge();
          if (!sync.isConfigured()) {
            syncNowBtn.disabled = true;
            setSyncStatus('Not configured');
            return;
          }
          await runSync();
        });

        syncNowBtn.addEventListener('click', runSync);

        return el('div', { class: 'settings-box' }, [
          el('h3', { class: 'settings-box__title', text: 'Cloud Sync (Supabase)' }),
          el('p', { class: 'settings-box__desc', text: 'Optional two-way sync via Supabase REST API. IndexedDB stays your local-first source of truth.' }),
          el('div', { class: 'field' }, [
            el('label', { class: 'field__label', for: 'sync-url', text: 'Supabase Project URL' }),
            urlInput,
          ]),
          el('div', { class: 'field' }, [
            el('label', { class: 'field__label', for: 'sync-key', text: 'Supabase Anon Key' }),
            keyInput,
          ]),
          el('div', { class: 'import-row' }, [saveBtn, syncNowBtn]),
          syncStatus,
        ]);
      })(),

      el('div', { class: 'settings-shortcuts-row' }, [
        el('span', { text: 'Keyboard shortcuts' }),
        el('button', {
          type: 'button',
          class: 'btn btn--small',
          on: {
            click: () => {
              finish(null, { keepOpen: true });
              openShortcutsModal();
            },
          },
        }, [el('kbd', { class: 'kbd', text: '?' }), ' View shortcuts']),
      ]),

      el('div', { class: 'modal__actions' }, [
        el('button', { type: 'button', class: 'btn', text: 'Done', on: { click: () => finish(null) } }),
      ]),
    ]);
  }, { wide: true });
}

/* ==========================================================================
   Keyboard Shortcuts Modal & Global Listener
   ========================================================================== */
function openShortcutsModal() {
  const items = [
    { keys: ['1'], desc: 'Switch to Today' },
    { keys: ['2'], desc: 'Switch to Projects' },
    { keys: ['3'], desc: 'Switch to Routine' },
    { keys: ['4'], desc: 'Switch to Calendar' },
    { keys: ['N'], desc: 'Jump to Today & focus Quick Add' },
    { keys: ['?'], desc: 'Open keyboard shortcuts' },
    { keys: ['Esc'], desc: 'Close open dialog' },
  ];

  presentModal((finish) => el('div', { class: 'modal__inner' }, [
    el('div', { class: 'modal__header' }, [
      el('div', {}, [
        el('p', { class: 'modal__eyebrow', text: 'Navigation' }),
        el('h2', { class: 'modal__title', id: 'modal-title', text: 'Keyboard Shortcuts' }),
      ]),
      iconButton('close', 'Close shortcuts', () => finish(null)),
    ]),
    el('ul', { class: 'shortcuts-list' }, items.map(({ keys, desc }) => el('li', { class: 'shortcut-row' }, [
      el('span', { class: 'shortcut-row__desc', text: desc }),
      el('span', { class: 'shortcut-row__keys' }, keys.map((k) => el('kbd', { class: 'kbd', text: k }))),
    ]))),
    el('div', { class: 'modal__actions' }, [
      el('button', { type: 'button', class: 'btn btn--primary', text: 'Got it', on: { click: () => finish(null) } }),
    ]),
  ]));
}

function onGlobalKeydown(event) {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (modal.open) return;

  const target = event.target;
  if (target && (target.isContentEditable || target.closest?.('input, textarea, select, [contenteditable="true"]'))) {
    return;
  }

  if (event.key >= '1' && event.key <= '4') {
    const route = ROUTES[Number(event.key) - 1];
    if (route) {
      event.preventDefault();
      window.location.hash = route;
    }
    return;
  }

  if (event.key === 'n' || event.key === 'N') {
    event.preventDefault();
    if (getRoute() !== 'today') {
      window.location.hash = 'today';
      setActiveTab('today');
    }
    document.getElementById('quick-add-input')?.focus();
    return;
  }

  if (event.key === '?') {
    event.preventDefault();
    openShortcutsModal();
  }
}

/* ==========================================================================
   Rendering & routing
   ========================================================================== */
function render() {
  renderToday();
  renderProjects();
  renderRoutine();
  renderCalendar();
}

function getRoute() {
  const hash = window.location.hash.replace('#', '');
  return ROUTES.includes(hash) ? hash : DEFAULT_ROUTE;
}

function setActiveTab(route) {
  for (const name of ROUTES) {
    const isActive = name === route;
    const tab = document.getElementById(`tab-${name}`);
    tab.setAttribute('aria-selected', String(isActive));
    tab.tabIndex = isActive ? 0 : -1;
    document.getElementById(`view-${name}`).hidden = !isActive;
  }
  document.title = `${route[0].toUpperCase()}${route.slice(1)} · Kairo`;
}

function onKeyNav(event) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const current = ROUTES.indexOf(getRoute());
  let next = current;
  if (event.key === 'ArrowRight') next = (current + 1) % ROUTES.length;
  if (event.key === 'ArrowLeft') next = (current - 1 + ROUTES.length) % ROUTES.length;
  if (event.key === 'Home') next = 0;
  if (event.key === 'End') next = ROUTES.length - 1;
  event.preventDefault();
  window.location.hash = ROUTES[next];
  document.getElementById(`tab-${ROUTES[next]}`).focus();
}

function setDbStatus(stateName, text) {
  const status = document.getElementById('db-status');
  status.dataset.state = stateName;
  status.querySelector('.status-text').textContent = text;
}

function refreshDbStatusBadge() {
  setDbStatus('ready', sync.isConfigured() ? 'Synced' : 'Saved locally');
}

/* ==========================================================================
   Boot
   ========================================================================== */
async function boot() {
  if (!window.location.hash) history.replaceState(null, '', `#${DEFAULT_ROUTE}`);
  setActiveTab(getRoute());
  window.addEventListener('hashchange', () => setActiveTab(getRoute()));
  document.querySelector('.pill-nav__track').addEventListener('keydown', onKeyNav);
  document.addEventListener('keydown', onGlobalKeydown);
  document.getElementById('new-project-btn').addEventListener('click', () => openProjectForm(null));
  document.getElementById('new-routine-btn').addEventListener('click', () => openRoutineForm(null));
  document.getElementById('settings-btn').addEventListener('click', () => openSettingsModal());

  const shiftMonth = (delta) => {
    const next = new Date(state.calYear, state.calMonth + delta, 1);
    state.calYear = next.getFullYear();
    state.calMonth = next.getMonth();
    renderCalendar();
  };
  document.getElementById('cal-prev').addEventListener('click', () => shiftMonth(-1));
  document.getElementById('cal-next').addEventListener('click', () => shiftMonth(1));
  document.getElementById('cal-today').addEventListener('click', () => {
    const now = new Date();
    state.calYear = now.getFullYear();
    state.calMonth = now.getMonth();
    renderCalendar();
  });

  try {
    await db.init();
    await loadState();
    state.ready = true;
    refreshDbStatusBadge();
    console.info('[app] IndexedDB ready:', {
      tasks: state.tasks.length,
      projects: state.projects.length,
      events: state.events.length,
      routines: state.routines.length,
    });
  } catch (error) {
    setDbStatus('error', 'Storage unavailable');
    console.error('[app] IndexedDB failed to initialize:', error);
    toast('Local storage is unavailable — changes won’t be saved.');
  }

  render();
  requestNativeNotifications();

  // Silent background sync on startup if Supabase is configured.
  if (state.ready && sync.isConfigured()) {
    sync.syncNow(db)
      .then(async (res) => {
        await loadState();
        render();
        console.info('[sync] Startup sync complete:', res);
      })
      .catch((err) => {
        console.warn('[sync] Startup sync skipped:', err?.message || err);
      });
  }

  // Keep "today" fresh: re-render when returning to the tab or each minute
  // (updates the "Now" time block and rolls over at midnight).
  let lastRender = toISODate() + nowHHMM();
  const isTyping = () => document.activeElement?.matches('input, textarea, select');
  const refreshIfStale = () => {
    const stamp = toISODate() + nowHHMM();
    if (stamp !== lastRender && !modal.open && !isTyping()) { lastRender = stamp; render(); }
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshIfStale(); });
  setInterval(refreshIfStale, 60 * 1000);

  // Exposed for manual testing in DevTools during development.
  window.dashboardDB = db;
}

boot();
