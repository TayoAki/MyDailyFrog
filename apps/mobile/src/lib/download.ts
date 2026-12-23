import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { ApiError, headersFor, type Remote } from '@/data/api';

const TYPES: Record<string, { mimeType: string; UTI: string }> = {
  pdf: { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' },
  png: { mimeType: 'image/png', UTI: 'public.png' },
  zip: { mimeType: 'application/zip', UTI: 'public.zip-archive' },
};

/** Downloads a file and opens the share sheet, where it can be saved or sent. */
export async function saveExport(remote: Remote, path: string, name: string): Promise<string | null> {
  const folder = new Directory(Paths.cache, 'exports');
  if (folder.exists) folder.delete();
  folder.create({ intermediates: true });
  const file = new File(folder, name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(-120));
  try {
    await File.downloadFileAsync(`${remote.base}${path}`, file, { headers: headersFor(remote), idempotent: true });
  } catch (error) {
    console.warn('Export failed:', error);
    throw new ApiError('The export did not arrive. Check your connection and try again.', 0, 'offline');
  }
  const type = TYPES[name.split('.').pop() ?? 'pdf'];
  await Sharing.shareAsync(file.uri, { ...type, dialogTitle: name });
  return null;
}
