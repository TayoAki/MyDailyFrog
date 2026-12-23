import { ApiError, headersFor, type Remote } from '@/data/api';

/** Downloads a file in the browser and returns its name. */
export async function saveExport(remote: Remote, path: string, name: string): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch(`${remote.base}${path}`, { headers: headersFor(remote) });
  } catch {
    throw new ApiError('You seem to be offline.', 0, 'offline');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message: string } };
    throw new ApiError(body.error?.message ?? 'The export did not work. Try again.', res.status, 'failed');
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim();
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return a.download;
}
