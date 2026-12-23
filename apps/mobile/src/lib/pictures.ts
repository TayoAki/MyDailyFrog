import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { bytesOf } from '@/data/files';
import { ApiError } from '@/data/api';

/** A picture made ready for a page: upright, not too large, and in a format every device can show. */
export interface Picture {
  data: Uint8Array<ArrayBuffer>;
  type: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  name: string;
}

export interface PictureOptions {
  /** Longest side in pixels. */
  max?: number;
  /** Width divided by height. Cuts off what does not fit. */
  crop?: number;
}

async function prepare(asset: { uri: string; width: number; height: number; mimeType?: string; fileName?: string | null }, { max = 2000, crop }: PictureOptions): Promise<Picture> {
  // The first pass turns the picture upright, so the sizes after it can be trusted.
  let image = await ImageManipulator.manipulate(asset.uri).renderAsync();
  let { width, height } = image;
  const work = ImageManipulator.manipulate(image);
  if (crop) {
    const w = Math.min(width, Math.round(height * crop));
    const h = Math.min(height, Math.round(width / crop));
    work.crop({ originX: Math.round((width - w) / 2), originY: Math.round((height - h) / 2), width: w, height: h });
    width = w;
    height = h;
  }
  const scale = Math.min(1, max / Math.max(width, height));
  if (scale < 1) work.resize({ width: Math.round(width * scale) });
  image = await work.renderAsync();
  const png = asset.mimeType === 'image/png' || asset.mimeType === 'image/webp' || asset.mimeType === 'image/gif';
  let saved = await image.saveAsync({ format: png ? SaveFormat.PNG : SaveFormat.JPEG, compress: 0.85 });
  let data = await bytesOf(saved.uri);
  // Photos that arrive as PNG would be huge.
  if (png && data.length > 3_000_000) {
    saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
    data = await bytesOf(saved.uri);
    return { data, type: 'image/jpeg', width: image.width, height: image.height, name: asset.fileName ?? 'Picture' };
  }
  return { data, type: png ? 'image/png' : 'image/jpeg', width: image.width, height: image.height, name: asset.fileName ?? 'Picture' };
}

export async function pickPicture(options: PictureOptions = {}): Promise<Picture | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  return result.canceled ? null : prepare(result.assets[0]!, options);
}

export async function takePicture(options: PictureOptions = {}): Promise<Picture | null> {
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  if (!granted) throw new ApiError('Allow the camera in the settings of your phone to take pictures.', 0, 'no_camera');
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  return result.canceled ? null : prepare(result.assets[0]!, options);
}

export const hasCamera = true;
