import Storage from 'expo-sqlite/kv-store';

/** Small key-value store on the device. Values are JSON. */
export async function load<T>(key: string): Promise<T | null> {
  const text = await Storage.getItem(key);
  if (text === null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function save(entries: Record<string, unknown>): Promise<void> {
  await Storage.multiSet(Object.entries(entries).map(([k, v]) => [k, JSON.stringify(v)]));
}

export async function drop(keys: string[]): Promise<void> {
  if (keys.length) await Storage.multiRemove(keys);
}

export async function keys(prefix: string): Promise<string[]> {
  return (await Storage.getAllKeys()).filter((k) => k.startsWith(prefix));
}
