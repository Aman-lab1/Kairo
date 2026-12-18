/**
 * sync.js — Zero-dependency Supabase PostgREST sync adapter.
 * Keeps IndexedDB (db.js) as the local-first primary source of truth.
 */

const CONFIG_KEY = 'kairo-supabase-config';
const TABLES = ['tasks', 'projects', 'events', 'routines'];

const DEFAULT_CONFIG = Object.freeze({
  url: '',
  anonKey: '',
  lastSyncedAt: null,
});

function normalizeUrl(url) {
  return typeof url === 'string' ? url.trim().replace(/\/+$/, '') : '';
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
  const nextUrl = normalizeUrl(url);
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

  await safeFetch(`${url}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(anonKey),
  }, table);
  return true;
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
 * Bidirectional last-write-wins sync across tasks, projects, events, and routines.
 * Uses `updatedAt` ISO string comparison.
 */
export async function syncNow(db) {
  const remoteData = await pullAll();
  let pushed = 0;
  let pulled = 0;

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
        await pushRecord(store, localRec);
        pushed += 1;
      } else if (localRec && remoteRec) {
        const localTs = String(localRec.updatedAt || '');
        const remoteTs = String(remoteRec.updatedAt || '');
        if (remoteTs > localTs) {
          await db.put(store, remoteRec, { preserveTimestamps: true });
          pulled += 1;
        } else if (localTs > remoteTs) {
          await pushRecord(store, localRec);
          pushed += 1;
        }
      }
    }
  }

  const lastSyncedAt = new Date().toISOString();
  const cfg = readStorage();
  writeStorage({ ...cfg, lastSyncedAt });

  return { status: 'ok', pushed, pulled, lastSyncedAt };
}

const sync = {
  getConfig,
  saveConfig,
  isConfigured,
  pushRecord,
  deleteRecord,
  pullAll,
  syncNow,
};

export default sync;
