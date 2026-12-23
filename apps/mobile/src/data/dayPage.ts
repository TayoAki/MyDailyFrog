import { dayOf, dayOfPage, dayPage, dayPageId, defaultCover, planOn, updatePaper, type Day, type Id, type PageElement } from '@frog/core';
import { useEffect } from 'react';
import { load } from '@/lib/kv';
import { ApiError } from './api';
import { createNotebook, openNotebook, release, setTrashed, useLibrary } from './library';
import type { Notebook } from './notebook';
import { homeBook, homePlace, usePlanner } from './planner';
import { useBook } from './useNotebook';

/** Beads look a little like a sun. */
const COVER = defaultCover(4);

/** Writes the plan of a day on its page. What somebody wrote around it stays. */
function writePlan(notebook: Notebook, day: Day): void {
  const update = updatePaper(planOn(usePlanner.getState().items.values(), day), day, notebook.state.elements[dayPageId(day)] ?? []);
  if (update) notebook.edit({ ...update, quiet: true });
}

/** Makes sure that a day has its page, with the plan on it. */
export async function readyDayPage(day: Day): Promise<{ notebookId: Id; pageId: Id }> {
  const book = homeBook();
  // Only the server says which notebook it is, so that two devices do not start two.
  if (!book?.notebookId) throw new ApiError('Your planner has not reached the server yet. Try again when you are connected.', 0, 'offline');
  const id = book.notebookId;
  const pageId = dayPageId(day);
  const page = dayPage(day, Date.now());
  const known = useLibrary.getState().items.find((n) => n.id === id);
  if (known?.trashedAt) await setTrashed(id, false);
  const notebook = await (known ? openNotebook(id) : createNotebook({ title: 'My days', cover: COVER, content: [{ page, elements: [] }] }, { id, place: homePlace() }));
  try {
    const { status, pages, problem } = notebook.state;
    if (status !== 'ready') throw new ApiError(problem ?? 'Your daily pages did not open. Try again when you are connected.', 0, 'offline');
    // Another device may have started the notebook a moment ago, without this page. So it is always sent as a change, too.
    const fresh = !known || !pages.some((p) => p.id === pageId);
    if (fresh) notebook.edit({ pages: [page], quiet: true });
    // The page of a day that is over stays the way it was.
    if (fresh || day >= dayOf()) writePlan(notebook, day);
  } finally {
    release(id);
  }
  return { notebookId: id, pageId };
}

/** Keeps the plan on an open page up to date. */
export function useDayPage(notebook: Notebook, pageId: Id | undefined): void {
  const ready = useBook(notebook, (s) => s.status === 'ready');
  const day = pageId ? dayOfPage(pageId) : null;
  useEffect(() => {
    if (!ready || !day || notebook.id !== homeBook()?.notebookId || day < dayOf()) return;
    writePlan(notebook, day);
    return usePlanner.subscribe((now, before) => {
      if (now.items !== before.items) writePlan(notebook, day);
    });
  }, [notebook, ready, day]);
}

/** What this device has of the page of a day, for a small picture of it. */
export async function dayPageHere(notebookId: Id | null, day: Day): Promise<PageElement[] | null> {
  return notebookId ? load<PageElement[]>(`nb/${notebookId}/p/${dayPageId(day)}`) : null;
}
