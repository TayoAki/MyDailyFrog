/** Small key-value store in IndexedDB, which has far more room than localStorage. */
const memory = new Map<string, unknown>();
let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open('my-daily-frog', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      // Some private windows have no storage. The app still works, but only while it is open.
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

const settle = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function write(work: (store: IDBObjectStore) => void): Promise<boolean> {
  const db = await open();
  if (!db) return false;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    work(tx.objectStore('kv'));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return true;
}

export async function load<T>(key: string): Promise<T | null> {
  const db = await open();
  if (!db) return (memory.get(key) as T) ?? null;
  return ((await settle(db.transaction('kv').objectStore('kv').get(key))) as T) ?? null;
}

export async function save(entries: Record<string, unknown>): Promise<void> {
  const stored = await write((store) => {
    for (const [k, v] of Object.entries(entries)) store.put(v, k);
  });
  if (!stored) for (const [k, v] of Object.entries(entries)) memory.set(k, v);
}

export async function drop(keys: string[]): Promise<void> {
  if (!keys.length) return;
  for (const k of keys) memory.delete(k);
  await write((store) => {
    for (const k of keys) store.delete(k);
  });
}

export async function keys(prefix: string): Promise<string[]> {
  const db = await open();
  if (!db) return [...memory.keys()].filter((k) => k.startsWith(prefix));
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
  return (await settle(db.transaction('kv').objectStore('kv').getAllKeys(range))) as string[];
}
