// Tiny IndexedDB wrapper. IndexedDB is the browser's built-in database;
// its raw API is callback-based, so we wrap each request in a Promise.

const DB_NAME = 'gym-log';
const VERSION = 1;
export const STORES = ['exercises', 'logs', 'meals', 'weights', 'settings'];

let dbPromise;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    // Runs on first open (or a VERSION bump): create the tables ("object stores").
    req.onupgradeneeded = () => {
      for (const name of STORES) {
        if (!req.result.objectStoreNames.contains(name)) {
          req.result.createObjectStore(name, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

// Run fn inside one transaction and wait until it is fully written to disk.
async function write(stores, fn) {
  const db = await open();
  const tx = db.transaction(stores, 'readwrite');
  fn(tx);
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export async function getAll(store) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const put = (store, item) => write(store, (tx) => tx.objectStore(store).put(item));
export const putMany = (store, items) =>
  write(store, (tx) => items.forEach((item) => tx.objectStore(store).put(item)));
export const del = (store, id) => write(store, (tx) => tx.objectStore(store).delete(id));

export async function exportAll() {
  const data = { app: 'gym-log', version: VERSION, exportedAt: new Date().toISOString() };
  for (const name of STORES) data[name] = await getAll(name);
  return data;
}

// Replaces everything with the backup's contents, all-or-nothing (one transaction).
export async function importAll(data) {
  if (data?.app !== 'gym-log' || !Array.isArray(data.exercises)) {
    throw new Error('Not a Gym Log backup file');
  }
  await write(STORES, (tx) => {
    for (const name of STORES) {
      const store = tx.objectStore(name);
      store.clear();
      for (const item of data[name] ?? []) store.put(item);
    }
  });
}
