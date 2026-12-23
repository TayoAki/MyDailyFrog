import { ApiError } from '@/data/api';
import type { Picture, PictureOptions } from './pictures';

export type { Picture, PictureOptions } from './pictures';

/** Makes a dropped, pasted or picked file upright and small enough for a page. */
export async function preparePicture(file: Blob & { name?: string }, { max = 2000, crop }: PictureOptions = {}): Promise<Picture> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ApiError('This browser cannot open that picture. Try a JPEG or PNG file.', 0, 'unreadable');
  }
  const w = crop ? Math.min(bitmap.width, Math.round(bitmap.height * crop)) : bitmap.width;
  const h = crop ? Math.min(bitmap.height, Math.round(bitmap.width / crop)) : bitmap.height;
  const scale = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - w) / 2, (bitmap.height - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const save = (type: string) => new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be saved.'))), type, 0.85));
  let type: Picture['type'] = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  let blob = await save(type);
  // Photos that arrive as PNG would be huge.
  if (type === 'image/png' && blob.size > 3_000_000) {
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    type = 'image/jpeg';
    blob = await save(type);
  }
  return { data: new Uint8Array(await blob.arrayBuffer()), type, width: canvas.width, height: canvas.height, name: file.name ?? 'Picture' };
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function pickPicture(options: PictureOptions = {}): Promise<Picture | null> {
  const file = await pickFile('image/*');
  return file && preparePicture(file, options);
}

export const takePicture = pickPicture;
/** The file picker of a phone's browser offers the camera itself. */
export const hasCamera = false;
