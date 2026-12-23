import type { ViewInstance } from 'react-native';
import { Dimensions } from 'react-native';
import { readNotifications, useLibrary } from '@/data/library';
import { useSession } from '@/data/session';
import { leaveAccount } from '@/dialogs/account';
import { openSchedules } from '@/dialogs/Schedule';
import { openSettings } from '@/dialogs/Settings';
import { openMenu } from '@/ui/Menu';
import { openPopover } from '@/ui/overlay';
import { News } from './News';

export const useUnread = (): number => useLibrary((s) => s.notifications.reduce((n, note) => n + (note.read ? 0 : 1), 0));

/** What is behind the avatar, on the shelf and in a notebook. */
export function openAccountMenu(anchor: ViewInstance): void {
  const unread = useLibrary.getState().notifications.filter((n) => !n.read).length;
  openMenu(
    anchor,
    [
      { heading: useSession.getState().user?.email ?? '' },
      {
        label: 'News from Pip',
        icon: 'bell',
        hint: unread ? `${unread} new` : undefined,
        run: () => void openPopover(anchor, (close) => <News close={close} />, { align: 'end', width: Math.min(360, Dimensions.get('window').width - 20), onClose: () => void readNotifications() }),
      },
      { label: 'Scheduled tasks', icon: 'calendar', run: openSchedules },
      { label: 'Settings', icon: 'settings', run: openSettings },
      'divider',
      { label: 'Sign out', icon: 'signOut', run: () => void leaveAccount() },
    ],
    { align: 'end', width: 250 },
  );
}
