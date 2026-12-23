import type { FileFrom, PickedFile } from './attachments';
import { preparePicture } from './pictures.web';

export type { FileFrom, PickedFile } from './attachments';

export async function readFiles(files: File[]): Promise<PickedFile[]> {
  return Promise.all(
    files.map(async (file) => (file.type === 'application/pdf' ? { name: file.name, type: file.type, data: new Uint8Array(await file.arrayBuffer()) } : preparePicture(file))),
  );
}

export function pickFiles(_from: FileFrom): Promise<PickedFile[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'application/pdf,image/*';
    input.onchange = () => readFiles([...(input.files ?? [])]).then(resolve, reject);
    input.oncancel = () => resolve([]);
    input.click();
  });
}
