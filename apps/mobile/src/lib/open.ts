import { dayOf, type Day, type Id } from '@frog/core';
import { router } from 'expo-router';
import { Keyboard } from 'react-native';
import { onNotification } from '@/data/library';
import { closeAll, toast } from '@/ui/overlay';

/** Puts away whatever is above the screens. Android would open the keyboard again for a field that was left some time ago. */
function clear(): void {
  closeAll();
  Keyboard.dismiss();
}

export function openPage(notebookId: Id, pageId?: Id | null): void {
  clear();
  router.navigate({ pathname: '/n/[id]', params: pageId ? { id: notebookId, page: pageId } : { id: notebookId } });
}

export const openShelf = (): void => router.dismissTo('/');

/** The planner, on a certain day or on today. */
export function openPlan(day?: Day): void {
  clear();
  // Today is not written down, so that it is tomorrow after midnight.
  const to = { pathname: '/plan', params: { view: day && 'day', day: day === dayOf() ? undefined : day } } as const;
  // It comes on top of the shelf. From a notebook, the way back leads there.
  if (router.canDismiss()) router.dismissTo(to);
  else router.navigate(to);
}

/** News that arrives while the app is open, with a way to get there. */
export function showNews(): void {
  onNotification((note) => {
    toast(note.body ? `${note.title}: ${note.body}` : note.title, note.notebookId ? { action: { label: 'Open', run: () => openPage(note.notebookId!, note.pageId) } } : {});
  });
}
