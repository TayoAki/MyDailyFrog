import * as DocumentPicker from 'expo-document-picker';
import { bytesOf } from '@/data/files';
import { pickPicture, takePicture } from './pictures';

/** A file for Pip to read. */
export interface PickedFile {
  name: string;
  type: 'application/pdf' | 'image/jpeg' | 'image/png';
  data: Uint8Array<ArrayBuffer>;
}

export type FileFrom = 'any' | 'photos' | 'camera' | 'files';

/** Lets the person choose what Pip should read. "any" only exists in browsers, which offer everything in one window. */
export async function pickFiles(from: FileFrom): Promise<PickedFile[]> {
  if (from !== 'files') {
    const picture = await (from === 'camera' ? takePicture() : pickPicture());
    return picture ? [picture] : [];
  }
  const { assets } = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', multiple: true, copyToCacheDirectory: true });
  return Promise.all((assets ?? []).map(async (a) => ({ name: a.name, type: 'application/pdf' as const, data: await bytesOf(a.uri) })));
}
