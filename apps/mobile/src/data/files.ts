import { Directory, File, Paths } from 'expo-file-system';

/** Pictures that were added on this device and may not have reached the server yet. */
const dir = new Directory(Paths.document, 'files');
const known = new Map<string, string>();

export async function openFiles(): Promise<void> {
  if (!dir.exists) dir.create({ intermediates: true });
  for (const f of dir.list()) if (f instanceof File) known.set(f.name, f.uri);
}

export async function keepFile(id: string, data: Uint8Array<ArrayBuffer>): Promise<void> {
  const file = new File(dir, id);
  file.create({ overwrite: true });
  await file.write(data);
  known.set(id, file.uri);
}

export const localUri = (id: string): string | null => known.get(id) ?? null;

export async function readFile(id: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const file = new File(dir, id);
  return file.exists ? ((await file.bytes()) as Uint8Array<ArrayBuffer>) : null;
}

export async function dropFiles(ids: string[]): Promise<void> {
  for (const id of ids) {
    known.delete(id);
    const file = new File(dir, id);
    if (file.exists) file.delete();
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
