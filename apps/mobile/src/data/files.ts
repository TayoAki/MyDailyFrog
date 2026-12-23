import { Directory, File, Paths } from 'expo-file-system';
import { freeConnection } from '@/lib/network';

/** Pictures that were added on this device and have not reached the server yet. */
const waiting = new Directory(Paths.document, 'files');
/** Copies of pictures that are on the server, so that pages are complete without a connection. The system may clear them. */
const copies = new Directory(Paths.cache, 'pictures');
/** With more than this, the oldest copies go. */
const LIMIT = 300_000_000;
/** Ends the name of a picture that has not arrived completely. */
const PART = '.part';

const known = new Map<string, string>();
const arriving = new Map<string, Promise<string>>();
/** Bytes that the copies take. Not counted yet when null. */
let used: number | null = null;
/** How often everything was removed. What was asked for before that is not stored anymore. */
let removals = 0;

export async function openFiles(): Promise<void> {
  for (const dir of [copies, waiting]) {
    if (!dir.exists) dir.create({ intermediates: true });
    for (const f of dir.list()) {
      if (!(f instanceof File)) continue;
      if (f.name.endsWith(PART)) f.delete();
      else known.set(f.name, f.uri);
    }
  }
}

export async function keepFile(id: string, data: Uint8Array<ArrayBuffer>): Promise<void> {
  const file = new File(waiting, id);
  file.create({ overwrite: true });
  await file.write(data);
  known.set(id, file.uri);
}

/** Makes a file with everything in it a copy. */
async function store(file: File, id: string): Promise<string> {
  const copy = new File(copies, id);
  await file.move(copy, { overwrite: true });
  known.set(id, copy.uri);
  if (used !== null) used += copy.size;
  return copy.uri;
}

/** The system may have removed the folder together with the pictures. */
function makeRoom(): void {
  if (!copies.exists) copies.create({ intermediates: true });
}

/** The server has the picture now. It stays here as a copy. */
export async function sentFile(id: string): Promise<void> {
  const file = new File(waiting, id);
  if (!file.exists) return;
  makeRoom();
  await store(file, id).catch((error) => console.warn('Could not keep a picture as a copy:', error));
}

export const localUri = (id: string): string | null => known.get(id) ?? null;

export async function readFile(id: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const uri = known.get(id);
  const file = uri ? new File(uri) : null;
  return file?.exists ? ((await file.bytes()) as Uint8Array<ArrayBuffer>) : null;
}

/** Address of a picture on this device. Fetches it from the server when it is not here. */
export function fetchFile(id: string, url: string): Promise<string> {
  const here = known.get(id);
  if (here) {
    if (new File(here).exists) return Promise.resolve(here);
    known.delete(id);
  }
  let arrival = arriving.get(id);
  if (!arrival) {
    arrival = (async () => {
      const before = removals;
      makeRoom();
      const file = new File(copies, id + PART);
      await File.downloadFileAsync(url, file, { idempotent: true });
      if (before !== removals) {
        if (file.exists) file.delete();
        throw new Error('Signed out before the picture was here.');
      }
      return store(file, id);
    })().finally(() => arriving.delete(id));
    arriving.set(id, arrival);
  }
  return arrival;
}

/** Fetches pictures before somebody looks at them, unless that would cost them money or a lot of space. */
export async function fetchFiles(ids: string[], url: (id: string) => string): Promise<void> {
  const missing = ids.filter((id) => !known.has(id));
  if (!missing.length || !(await freeConnection())) return;
  used ??= tidy();
  const before = removals;
  let failures = 0;
  for (const id of missing) {
    // What does not arrive now is asked for again when somebody looks at it.
    if (used > LIMIT * 0.8 || failures > 2 || before !== removals) return;
    await fetchFile(id, url(id)).catch(() => failures++);
  }
}

/** Removes the oldest copies when there are too many. Returns how much is left. */
function tidy(): number {
  const all = copies.list().flatMap((f) => (f instanceof File && !f.name.endsWith(PART) ? [{ f, size: f.size, at: f.modificationTime ?? 0 }] : []));
  let total = 0;
  for (const { f, size } of all.sort((a, b) => b.at - a.at)) {
    if (total + size <= LIMIT) total += size;
    else {
      known.delete(f.name);
      f.delete();
    }
  }
  return total;
}

/** Removes every picture from this device. */
export async function dropFiles(): Promise<void> {
  removals++;
  known.clear();
  arriving.clear();
  used = null;
  for (const dir of [copies, waiting]) {
    if (dir.exists) dir.delete();
    dir.create({ intermediates: true });
  }
}

/** Bytes of a file the person picked. */
export async function bytesOf(uri: string): Promise<Uint8Array<ArrayBuffer>> {
  return (await new File(uri).bytes()) as Uint8Array<ArrayBuffer>;
}

// Speech that still has to be written down. Nobody plays it, so it needs no address.

const speech = new Directory(Paths.document, 'speech');

export async function keepSpeech(id: string, data: Uint8Array<ArrayBuffer>): Promise<void> {
  if (!speech.exists) speech.create({ intermediates: true });
  const file = new File(speech, id);
  file.create({ overwrite: true });
  await file.write(data);
}

export async function readSpeech(id: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const file = new File(speech, id);
  return file.exists ? ((await file.bytes()) as Uint8Array<ArrayBuffer>) : null;
}

/** Without ids, all of it. */
export async function dropSpeech(ids?: string[]): Promise<void> {
  if (!speech.exists) return;
  if (!ids) speech.delete();
  else
    for (const id of ids) {
      const file = new File(speech, id);
      if (file.exists) file.delete();
    }
}
