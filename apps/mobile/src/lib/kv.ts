import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

let opening: Promise<SQLiteDatabase> | null = null;

function open(): Promise<SQLiteDatabase> {
  opening ??= openDatabaseAsync('frog.db')
    .then(async (db) => {
      await db.execAsync('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);');
      return db;
    })
    .catch((error) => {
      opening = null;
      throw error;
    });
  return opening;
}

let last: Promise<unknown> = Promise.resolve();

/** SQLite refuses to write while something else does, so everything waits for what was asked before it. */
function queue<T>(work: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
  const result = last.then(open).then(work);
  last = result.catch(() => {});
  return result;
}

/** Small key-value store on the device. Values are JSON. */
export async function load<T>(key: string): Promise<T | null> {
  const row = await queue((db) => db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key));
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

/** Stores all of it or nothing. */
export async function save(entries: Record<string, unknown>): Promise<void> {
  const rows = Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]);
  await queue((db) =>
    db.withTransactionAsync(async () => {
      for (const row of rows) await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', row);
    }),
  );
}

export async function drop(keys: string[]): Promise<void> {
  if (!keys.length) return;
  await queue((db) =>
    db.withTransactionAsync(async () => {
      for (const key of keys) await db.runAsync('DELETE FROM kv WHERE key = ?', key);
    }),
  );
}

export async function keys(prefix: string): Promise<string[]> {
  const rows = await queue((db) => db.getAllAsync<{ key: string }>('SELECT key FROM kv WHERE key >= ? AND key < ?', prefix, `${prefix}\uffff`));
  return rows.map((r) => r.key);
}
