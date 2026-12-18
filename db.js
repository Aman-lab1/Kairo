/**
 * db.js — Promise-based IndexedDB wrapper.
 * Stores: tasks, projects, events, routines. All records are flat JSON with
 * `id`, `createdAt`, `updatedAt`. See ARCHITECTURE.md §4–5.
 */

const DB_NAME = 'personal-dashboard';
const DB_VERSION = 2;

export const STORES = Object.freeze({
  TASKS: 'tasks',
  PROJECTS: 'projects',
  EVENTS: 'events',
  ROUTINES: 'routines',
});

const SCHEMA = {
  [STORES.TASKS]: ['projectId', 'dueDate', 'status', 'updatedAt'],
  [STORES.PROJECTS]: ['status', 'updatedAt'],
  [STORES.EVENTS]: ['date', 'type', 'updatedAt'],
  [STORES.ROUTINES]: ['startDate', 'updatedAt'],
};

let dbPromise = null;

/** Wrap an IDBRequest in a Promise. */
function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Resolve when a transaction completes (or reject on error/abort). */
function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

function assertStore(store) {
  if (!Object.prototype.hasOwnProperty.call(SCHEMA, store)) {
    throw new Error(`Unknown store "${store}". Expected one of: ${Object.keys(SCHEMA).join(', ')}`);
  }
}

function generateId() {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Fallback for older browsers / non-secure contexts.
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/** Open (and if needed, create/upgrade) the database. Idempotent. */
export function init() {
  if (dbPromise) return dbPromise;

  if (!('indexedDB' in globalThis)) {
    return Promise.reject(new Error('IndexedDB is not supported in this browser.'));
  }

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      const tx = request.transaction;

      for (const [storeName, indexes] of Object.entries(SCHEMA)) {
        const store = db.objectStoreNames.contains(storeName)
          ? tx.objectStore(storeName)
          : db.createObjectStore(storeName, { keyPath: 'id' });

        for (const field of indexes) {
          if (!store.indexNames.contains(field)) {
            store.createIndex(field, field, { unique: false });
          }
        }
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      // If another tab upgrades the schema, close so it isn't blocked.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };

    request.onblocked = () => {
      console.warn('[db] Open blocked: close other tabs running this dashboard.');
    };
  });

  return dbPromise;
}

async function withStore(store, mode, fn) {
  assertStore(store);
  const db = await init();
  const tx = db.transaction(store, mode);
  const done = txDone(tx);
  done.catch(() => {}); // surfaced via the await below
  const result = await fn(tx.objectStore(store));
  await done;
  return result;
}

/** Get every record in a store. */
export function getAll(store) {
  return withStore(store, 'readonly', (os) => promisify(os.getAll()));
}

/** Get a single record by id. */
export function get(store, id) {
  return withStore(store, 'readonly', (os) => promisify(os.get(id)));
}

/**
 * Insert or update a record. Auto-assigns `id` and `createdAt` if missing
 * and refreshes `updatedAt` unless `preserveTimestamps` is true (used by sync).
 * Returns the saved record.
 */
export function put(store, record, { preserveTimestamps = false } = {}) {
  if (!record || typeof record !== 'object') {
    return Promise.reject(new TypeError('put() expects a record object'));
  }
  const now = new Date().toISOString();
  const saved = {
    ...record,
    id: record.id || generateId(),
    createdAt: record.createdAt || now,
    updatedAt: preserveTimestamps && record.updatedAt ? record.updatedAt : now,
  };
  return withStore(store, 'readwrite', async (os) => {
    await promisify(os.put(saved));
    return saved;
  });
}

/** Delete a record by id. */
export function remove(store, id) {
  return withStore(store, 'readwrite', (os) => promisify(os.delete(id)));
}

/** Delete several records by id in a single transaction. */
export function removeMany(store, ids) {
  return withStore(store, 'readwrite', (os) =>
    Promise.all(ids.map((id) => promisify(os.delete(id)))).then(() => undefined));
}

/** Remove all records from a store. */
export function clear(store) {
  return withStore(store, 'readwrite', (os) => promisify(os.clear()));
}

/** Count records in a store. */
export function count(store) {
  return withStore(store, 'readonly', (os) => promisify(os.count()));
}

const ALL_STORES = Object.values(STORES);
const BACKUP_APP = 'personal-dashboard';
const SUPPORTED_SCHEMA_VERSIONS = [1, 2];

function validateBackup(backup) {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
    throw new Error('Invalid backup file: expected a JSON object.');
  }
  if (backup.app !== BACKUP_APP) {
    throw new Error(`Unrecognized backup file (expected app "${BACKUP_APP}").`);
  }
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(backup.schemaVersion)) {
    throw new Error(`Unsupported schemaVersion "${backup.schemaVersion}".`);
  }
  if (!backup.data || typeof backup.data !== 'object') {
    throw new Error('Invalid backup file: missing "data" section.');
  }
  for (const store of ALL_STORES) {
    // Backward compatibility: V1 backups do not contain a `routines` array.
    if (store === STORES.ROUTINES && backup.data[store] === undefined) continue;
    const records = backup.data[store];
    if (!Array.isArray(records)) {
      throw new Error(`Invalid backup file: "data.${store}" must be an array.`);
    }
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
        throw new Error(`Invalid record at data.${store}[${i}].`);
      }
      if (typeof rec.id !== 'string' || !rec.id.trim()) {
        throw new Error(`Record at data.${store}[${i}] is missing a valid string "id".`);
      }
      if (typeof rec.updatedAt !== 'string' || !rec.updatedAt.trim()) {
        throw new Error(`Record at data.${store}[${i}] is missing a valid "updatedAt" timestamp.`);
      }
    }
  }
}

/** Export all stores as a versioned JSON backup object. */
export async function exportAll() {
  const db = await init();
  const tx = db.transaction(ALL_STORES, 'readonly');
  const done = txDone(tx);
  done.catch(() => {});
  const [tasks, projects, events, routines] = await Promise.all(
    ALL_STORES.map((store) => promisify(tx.objectStore(store).getAll())),
  );
  await done;
  return {
    app: BACKUP_APP,
    schemaVersion: DB_VERSION,
    exportedAt: new Date().toISOString(),
    data: { tasks, projects, events, routines },
  };
}

/**
 * Import a validated backup object in a single atomic transaction.
 * @param {object} backup
 * @param {{ mode?: 'replace' | 'merge' }} [options]
 */
export async function importAll(backup, { mode = 'replace' } = {}) {
  if (mode !== 'replace' && mode !== 'merge') {
    throw new Error(`Invalid import mode "${mode}". Expected "replace" or "merge".`);
  }
  validateBackup(backup);

  const db = await init();
  const tx = db.transaction(ALL_STORES, 'readwrite');
  const done = txDone(tx);
  done.catch(() => {});

  const summary = { mode, tasks: 0, projects: 0, events: 0, routines: 0 };

  try {
    for (const store of ALL_STORES) {
      const os = tx.objectStore(store);
      const incoming = store === STORES.ROUTINES && backup.data[store] === undefined
        ? []
        : backup.data[store];

      if (mode === 'replace') {
        await promisify(os.clear());
        for (const rec of incoming) {
          await promisify(os.put(rec));
          summary[store] += 1;
        }
      } else {
        const existing = await promisify(os.getAll());
        const byId = new Map(existing.map((r) => [r.id, r]));
        for (const rec of incoming) {
          const prev = byId.get(rec.id);
          if (!prev || String(rec.updatedAt) >= String(prev.updatedAt)) {
            await promisify(os.put(rec));
            summary[store] += 1;
          }
        }
      }
    }
    await done;
    return summary;
  } catch (error) {
    try { tx.abort(); } catch { /* already aborted or finished */ }
    throw error;
  }
}

const db = {
  STORES,
  init,
  getAll,
  get,
  put,
  delete: remove,
  deleteMany: removeMany,
  clear,
  count,
  exportAll,
  importAll,
  generateId,
};

export default db;
