import type { Id } from '@frog/core';
import { router } from 'expo-router';
import { onNotification } from '@/data/library';
import { closeAll, toast } from '@/ui/overlay';

export function openPage(notebookId: Id, pageId?: Id | null): void {
  closeAll();
  router.navigate({ pathname: '/n/[id]', params: pageId ? { id: notebookId, page: pageId } : { id: notebookId } });
}

export const openShelf = (): void => router.dismissTo('/');

/** News that arrives while the app is open, with a way to get there. */
export function showNews(): void {
  onNotification((note) => {
    toast(note.body ? `${note.title}: ${note.body}` : note.title, note.notebookId ? { action: { label: 'Open', run: () => openPage(note.notebookId!, note.pageId) } } : {});
  });
}
