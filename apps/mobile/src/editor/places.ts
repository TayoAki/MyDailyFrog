import type { Id } from '@frog/core';
import { load, save } from '@/lib/kv';

const KEY = 'editor/places';
let places: [notebook: Id, page: Id][] = [];

/** Where someone was in each notebook, to go on there the next time. */
export async function loadPlaces(): Promise<void> {
  places = (await load<typeof places>(KEY)) ?? [];
}

export const lastPage = (notebookId: Id): Id | null => places.find(([id]) => id === notebookId)?.[1] ?? null;

export function rememberPage(notebookId: Id, pageId: Id): void {
  if (lastPage(notebookId) === pageId) return;
  places = [[notebookId, pageId] as (typeof places)[number], ...places.filter(([id]) => id !== notebookId)].slice(0, 300);
  void save({ [KEY]: places });
}
