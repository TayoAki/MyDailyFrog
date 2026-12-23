export const openFiles = async () => {};
const files = new Map<string, Uint8Array<ArrayBuffer>>();
export const keepFile = async (id: string, data: Uint8Array<ArrayBuffer>) => void files.set(id, data);
export const readFile = async (id: string) => files.get(id) ?? null;
/** Pictures the server has. They stay here as copies. */
export const copies = new Set<string>();
export const sentFile = async (id: string) => void copies.add(id);
export const fetchFiles = async (ids: string[], url: (id: string) => string) => {
  for (const id of ids) {
    if (files.has(id)) continue;
    const answer = await fetch(url(id));
    if (!answer.ok) continue;
    files.set(id, new Uint8Array(await answer.arrayBuffer()));
    copies.add(id);
  }
};
export const dropFiles = async () => files.clear();
export const localUri = (id: string) => (files.has(id) ? `local:${id}` : null);

const speech = new Map<string, Uint8Array<ArrayBuffer>>();
export const keepSpeech = async (id: string, data: Uint8Array<ArrayBuffer>) => void speech.set(id, data);
export const readSpeech = async (id: string) => speech.get(id) ?? null;
export const dropSpeech = async (ids?: string[]) => (ids ?? [...speech.keys()]).forEach((id) => speech.delete(id));
export const spoken = () => [...speech.keys()];
