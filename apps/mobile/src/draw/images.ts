import type { Id } from '@frog/core';
import { fileUrl, type Remote } from '@/data/api';
import { localUri } from '@/data/files';
import { remote, type Place } from '@/data/session';
import type { ImageSource } from './Prims';

const sources = new Map<string, ImageSource>();

/** Finds pictures on this device first, then on the notebook's server. The same function is returned for the same server. */
export function imagesOf(from: Pick<Remote, 'base'>): ImageSource {
  let source = sources.get(from.base);
  if (!source) {
    source = (id: Id) => localUri(id) ?? fileUrl(from, id);
    sources.set(from.base, source);
  }
  return source;
}

export const imagesAt = (place: Place): ImageSource => imagesOf(remote(place));
