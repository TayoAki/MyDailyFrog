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

/** The server has the picture now. Its object URL stays valid until the page is closed, so it does not vanish from the screen. */
export const sentFile = (id: string): Promise<void> => drop([key(id)]);

/** Browsers keep what they have fetched by themselves. */
export async function fetchFiles(_ids: string[], _url: (id: string) => string): Promise<void> {}

/** Removes every picture from this device. */
export async function dropFiles(): Promise<void> {
  known.clear();
  await drop(await keys('files/'));
}

export async function bytesOf(uri: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await fetch(uri)).arrayBuffer());
}

// Speech that still has to be written down. Nobody plays it, so it needs no address.

const spoken = (id: string) => `speech/${id}`;

export const keepSpeech = (id: string, data: Uint8Array<ArrayBuffer>): Promise<void> => save({ [spoken(id)]: data });

export const readSpeech = (id: string): Promise<Uint8Array<ArrayBuffer> | null> => load<Uint8Array<ArrayBuffer>>(spoken(id));

/** Without ids, all of it. */
export async function dropSpeech(ids?: string[]): Promise<void> {
  await drop(ids ? ids.map(spoken) : await keys('speech/'));
}
