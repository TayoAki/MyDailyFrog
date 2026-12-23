/** Stands in for the device's storage. `use` switches between devices. */
const devices = new Map<string, Map<string, string>>();
let now = new Map<string, string>();
let refusals = 0;
/** The next times something is stored, the device refuses, as it does when it is full. */
export function refuse(times: number): void {
  refusals = times;
}
export function use(device: string): void {
  if (!devices.has(device)) devices.set(device, new Map());
  now = devices.get(device)!;
}
export async function load<T>(key: string): Promise<T | null> {
  const v = now.get(key);
  return v === undefined ? null : (JSON.parse(v) as T);
}
export async function save(entries: Record<string, unknown>): Promise<void> {
  if (refusals && refusals--) throw new Error('database or disk is full');
  for (const [k, v] of Object.entries(entries)) now.set(k, JSON.stringify(v));
}
export async function drop(keys: string[]): Promise<void> {
  for (const k of keys) now.delete(k);
}
export async function keys(prefix: string): Promise<string[]> {
  return [...now.keys()].filter((k) => k.startsWith(prefix));
}
