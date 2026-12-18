/**
 * sync.js — Zero-dependency Supabase PostgREST sync adapter.
 * Keeps IndexedDB (db.js) as the local-first primary source of truth.
 */

const CONFIG_KEY = 'kairo-supabase-config';
const LAST_PURGE_KEY = 'kairo-last-purge-at';
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const DONE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const TABLES = ['tasks', 'projects', 'events', 'routines'];

const DEFAULT_CONFIG = Object.freeze({
  url: '',
  anonKey: '',
  lastSyncedAt: null,
});

let activeSyncPromise = null;

function toEpochMs(iso) {
  return typeof iso === 'string' && iso.trim() ? Date.parse(iso) : NaN;
}

function normalizeUrl(url, { strict = false } = {}) {
  const trimmed = typeof url === 'string' ? url.trim().replace(/\/+$/, '') : '';
  if (!trimmed) return '';
  if (strict) {
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error('Supabase Project URL must be a valid https:// URL.');
    }
    const isLocalHttp = parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalHttp) {
      throw new Error('Supabase Project URL must start with https:// (or http://localhost for local dev).');
    }
  }
  return trimmed;
}

function readStorage() {
  try {
    const raw = globalThis.localStorage?.getItem(CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      url: normalizeUrl(parsed?.url || ''),
      anonKey: typeof parsed?.anonKey === 'string' ? parsed.anonKey.trim() : '',
      lastSyncedAt: typeof parsed?.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function writeStorage(cfg) {
  try {
    globalThis.localStorage?.setItem(CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

/** Read current Supabase config from localStorage. */
export function getConfig() {
  return readStorage();
}

/** Save Supabase URL & anon key to localStorage. */
export function saveConfig({ url = '', anonKey = '' } = {}) {
  const prev = readStorage();
  const nextUrl = normalizeUrl(url, { strict: true });
  const nextKey = typeof anonKey === 'string' ? anonKey.trim() : '';
  const next = {
    url: nextUrl,
    anonKey: nextKey,
    lastSyncedAt: nextUrl && nextUrl === prev.url ? prev.lastSyncedAt : null,
  };
  writeStorage(next);
  return next;
}

/** Whether both Supabase URL and anon key are configured. */
export function isConfigured() {
  const { url, anonKey } = readStorage();
  return Boolean(url && anonKey);
}

function authHeaders(anonKey, extra = {}) {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    ...extra,
  };
}

async function parseError(res, table) {
  let detail = '';
  try {
    const body = await res.json();
    detail = body?.message || body?.error || body?.hint || '';
  } catch {
    // Non-JSON response body
  }
  if (res.status === 401 || res.status === 403) {
    return new Error('Authentication failed — check your Supabase Anon Key and table RLS policies.');
  }
  if (res.status === 404) {
    return new Error(`Table "${table}" not found on Supabase (404).`);
  }
  return new Error(detail ? `Supabase error (${res.status}): ${detail}` : `Supabase request failed (${res.status}).`);
}

async function safeFetch(url, options, table) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error('Could not reach Supabase — check your internet connection and Project URL.');
  }
  if (!res.ok) {
    throw await parseError(res, table);
  }
  return res;
}

/** Upsert a single record by `id` into Supabase. */
export async function pushRecord(table, record) {
  const { url, anonKey } = readStorage();
  if (!url || !anonKey) return null;

  await safeFetch(`${url}/rest/v1/${table}`, {
    method: 'POST',
    headers: authHeaders(anonKey, {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates',
    }),
    body: JSON.stringify(record),
  }, table);
  return record;
}

/** Delete a single record by `id` from Supabase. */
export async function deleteRecord(table, id) {
  const { url, anonKey } = readStorage();
  if (!url || !anonKey) return null;

  try {
    await safeFetch(`${url}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: authHeaders(anonKey),
    }, table);
    return true;
  } catch (error) {
    console.error(`[sync] Failed to delete ${table}/${id} from Supabase:`, error.message);
    throw error;
  }
}

/** Fetch all four tables from Supabase. */
export async function pullAll() {
  const { url, anonKey } = readStorage();
  if (!url || !anonKey) {
    throw new Error('Supabase is not configured. Enter your Project URL and Anon Key first.');
  }

  const results = await Promise.all(TABLES.map(async (table) => {
    const res = await safeFetch(`${url}/rest/v1/${table}?select=*`, {
      method: 'GET',
      headers: authHeaders(anonKey),
    }, table);
    const rows = await res.json();
    return [table, Array.isArray(rows) ? rows : []];
  }));

  return Object.fromEntries(results);
}

/**
 * Purge completed tasks older than 30 days locally and on Supabase (at most once per day).
 */
export async function purgeOldDoneTasks(db) {
  try {
    const lastPurgeRaw = globalThis.localStorage?.getItem(LAST_PURGE_KEY);
    if (lastPurgeRaw) {
      const elapsed = Date.now() - Date.parse(lastPurgeRaw);
      if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < PURGE_INTERVAL_MS) {
        return 0;
      }
    }
  } catch {
    // Ignore localStorage read errors.
  }

  const cutoffMs = Date.now() - DONE_RETENTION_MS;
  const cutoff = new Date(cutoffMs).toISOString();
  const localTasks = await db.getAll('tasks');
  const staleIds = localTasks
    .filter((t) => {
      if (t.status !== 'done') return false;
      const doneMs = toEpochMs(t.completedAt);
      return Number.isFinite(doneMs) && doneMs < cutoffMs;
    })
    .map((t) => t.id);

  if (staleIds.length) {
    if (typeof db.deleteMany === 'function') {
      await db.deleteMany('tasks', staleIds);
    } else {
      await Promise.all(staleIds.map((id) => db.delete('tasks', id)));
    }
  }

  const { url, anonKey } = readStorage();
  if (url && anonKey) {
    await safeFetch(
      `${url}/rest/v1/tasks?status=eq.done&completedAt=lt.${encodeURIComponent(cutoff)}`,
      {
        method: 'DELETE',
        headers: authHeaders(anonKey),
      },
      'tasks',
    );
  }

  try {
    globalThis.localStorage?.setItem(LAST_PURGE_KEY, new Date().toISOString());
  } catch {
    // Ignore localStorage write errors.
  }

  return staleIds.length;
}

async function runSyncNow(db) {
  const { lastSyncedAt: prevSyncedAt } = readStorage();
  const prevSyncedMs = toEpochMs(prevSyncedAt);
  const purged = await purgeOldDoneTasks(db);
  const remoteData = await pullAll();
  let pushed = 0;
  let pulled = 0;
  let deleted = 0;

  for (const store of TABLES) {
    const localRows = await db.getAll(store);
    const remoteRows = remoteData[store] || [];

    const localMap = new Map(localRows.map((r) => [r.id, r]));
    const remoteMap = new Map(remoteRows.map((r) => [r.id, r]));
    const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);

    for (const id of allIds) {
      const localRec = localMap.get(id);
      const remoteRec = remoteMap.get(id);

      if (remoteRec && !localRec) {
        await db.put(store, remoteRec, { preserveTimestamps: true });
        pulled += 1;
      } else if (localRec && !remoteRec) {
        const localMs = toEpochMs(localRec.updatedAt);
        if (Number.isFinite(prevSyncedMs) && Number.isFinite(localMs) && localMs <= prevSyncedMs) {
          await db.delete(store, localRec.id);
          deleted += 1;
        } else {
          await pushRecord(store, localRec);
          pushed += 1;
        }
      } else if (localRec && remoteRec) {
        const localMs = toEpochMs(localRec.updatedAt);
        const remoteMs = toEpochMs(remoteRec.updatedAt);
        if (Number.isFinite(remoteMs) && (!Number.isFinite(localMs) || remoteMs > localMs)) {
          await db.put(store, remoteRec, { preserveTimestamps: true });
          pulled += 1;
        } else if (Number.isFinite(localMs) && (!Number.isFinite(remoteMs) || localMs > remoteMs)) {
          await pushRecord(store, localRec);
          pushed += 1;
        }
      }
    }
  }

  const lastSyncedAt = new Date().toISOString();
  const cfg = readStorage();
  writeStorage({ ...cfg, lastSyncedAt });

  return { status: 'ok', pushed, pulled, deleted, purged, lastSyncedAt };
}

/**
 * Bidirectional last-write-wins sync across tasks, projects, events, and routines.
 * Uses an in-flight mutex to prevent overlapping sync runs.
 */
export function syncNow(db) {
  if (activeSyncPromise) return activeSyncPromise;
  activeSyncPromise = runSyncNow(db).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

const sync = {
  getConfig,
  saveConfig,
  isConfigured,
  pushRecord,
  deleteRecord,
  pullAll,
  purgeOldDoneTasks,
  syncNow,
};

export default sync;
