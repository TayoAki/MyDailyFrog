const files = new Map<string, Uint8Array<ArrayBuffer>>();
export const keepFile = async (id: string, data: Uint8Array<ArrayBuffer>) => void files.set(id, data);
export const readFile = async (id: string) => files.get(id) ?? null;
export const dropFiles = async (ids: string[]) => ids.forEach((id) => files.delete(id));
export const localUri = (id: string) => (files.has(id) ? `local:${id}` : null);

const speech = new Map<string, Uint8Array<ArrayBuffer>>();
export const keepSpeech = async (id: string, data: Uint8Array<ArrayBuffer>) => void speech.set(id, data);
export const readSpeech = async (id: string) => speech.get(id) ?? null;
export const dropSpeech = async (ids?: string[]) => (ids ?? [...speech.keys()]).forEach((id) => speech.delete(id));
export const spoken = () => [...speech.keys()];
