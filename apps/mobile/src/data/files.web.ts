import { drop, keys, load, save } from '@/lib/kv';

/** Pictures that were added in this browser and may not have reached the server yet. */
const known = new Map<string, string>();
const key = (id: string) => `files/${id}`;

function show(id: string, data: Uint8Array<ArrayBuffer>): void {
  known.set(id, URL.createObjectURL(new Blob([data])));
}

export async function openFiles(): Promise<void> {
  for (const k of await keys('files/')) {
    const data = await load<Uint8Array<ArrayBuffer>>(k);
    if (data) show(k.slice(6), data);
  }
}

export async function keepFile(id: string, data: Uint8Array<ArrayBuffer>): Promise<void> {
  await save({ [key(id)]: data });
  show(id, data);
}

export const localUri = (id: string): string | null => known.get(id) ?? null;

export const readFile = (id: string): Promise<Uint8Array<ArrayBuffer> | null> => load<Uint8Array<ArrayBuffer>>(key(id));

export async function dropFiles(ids: string[]): Promise<void> {
  // The object URL stays valid until the page is closed, so a picture on screen does not vanish.
  await drop(ids.map(key));
}

export async function bytesOf(uri: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await fetch(uri)).arrayBuffer());
}
