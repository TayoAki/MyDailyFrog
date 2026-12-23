/** Small key-value store in IndexedDB, which has far more room than localStorage. */

/** A new value, or a key alone to take it out. */
type Change = [key: string, value?: unknown];

/** For private windows without storage. The app still works there, but only while it is open. */
const memory = new Map<string, unknown>();
let opening: Promise<IDBDatabase | null> | null = null;

const connect = (): Promise<IDBDatabase | null> =>
  new Promise((resolve) => {
    try {
      const req = indexedDB.open('my-daily-frog', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

function open(): Promise<IDBDatabase | null> {
  opening ??= connect().then(async (db) => {
    if (db) await bringRest(db);
    return db;
  });
  return opening;
}

const settle = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

function write(db: IDBDatabase, changes: Change[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    const store = tx.objectStore('kv');
    for (const change of changes) {
      if (change.length > 1) store.put(change[1], change[0]);
      else store.delete(change[0]);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// A browser drops what is still on its way into the database when somebody closes the tab. That is kept in localStorage,
// which is written at once, and goes into the database the next time.

const REST = 'frog.rest';
const underway = new Map<string, Change>();
let leaving = false;

function keepRest(): void {
  // Pictures and speech are too much for it. They were stored when they were made.
  const rest = [...underway].filter(([, change]) => !(change[1] instanceof Uint8Array));
  if (!rest.length) return;
  try {
    const before = JSON.parse(localStorage.getItem(REST) ?? '[]') as Change[];
    localStorage.setItem(REST, JSON.stringify([...new Map([...before.map((change): [string, Change] => [change[0], change]), ...rest]).values()]));
  } catch {
    // It is full, or there is none.
  }
}

/** Always before anything newer is stored. */
async function bringRest(db: IDBDatabase): Promise<void> {
  try {
    const rest = localStorage.getItem(REST);
    if (!rest) return;
    try {
      await write(db, JSON.parse(rest) as Change[]);
    } catch (error) {
      console.warn('Could not store what was left from the last time:', error);
    }
    // Another tab may have left something in the meantime.
    if (localStorage.getItem(REST) === rest) localStorage.removeItem(REST);
  } catch {
    // There is no localStorage, so nothing is in it.
  }
}

window.addEventListener('pagehide', () => {
  leaving = true;
  keepRest();
});
window.addEventListener('pageshow', (e) => {
  leaving = false;
  // The browser had kept the page, and somebody came back to it.
  if (e.persisted) void open().then((db) => db && bringRest(db));
});

async function change(changes: Change[]): Promise<void> {
  for (const c of changes) underway.set(c[0], c);
  if (leaving) keepRest();
  const db = await open();
  if (db) await write(db, changes);
  else for (const c of changes) c.length > 1 ? memory.set(c[0], c[1]) : memory.delete(c[0]);
  for (const c of changes) if (underway.get(c[0]) === c) underway.delete(c[0]);
}

export async function load<T>(key: string): Promise<T | null> {
  const db = await open();
  if (!db) return (memory.get(key) as T) ?? null;
  return ((await settle(db.transaction('kv').objectStore('kv').get(key))) as T) ?? null;
}

export const save = (entries: Record<string, unknown>): Promise<void> => change(Object.entries(entries));

export async function drop(keys: string[]): Promise<void> {
  if (keys.length) await change(keys.map((key): Change => [key]));
}

export async function keys(prefix: string): Promise<string[]> {
  const db = await open();
  if (!db) return [...memory.keys()].filter((k) => k.startsWith(prefix));
  // What another tab left counts, too. After signing out, nothing of it may stay.
  await bringRest(db);
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
  return (await settle(db.transaction('kv').objectStore('kv').getAllKeys(range))) as string[];
}
