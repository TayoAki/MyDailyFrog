import { useRef } from 'react';
import { Dimensions, type ViewInstance } from 'react-native';
import { readNotifications, useLibrary } from '@/data/library';
import { useSession } from '@/data/session';
import { leaveAccount } from '@/dialogs/account';
import { openSchedules } from '@/dialogs/Schedule';
import { openSettings } from '@/dialogs/Settings';
import { Avatar } from '@/ui/Avatar';
import { openMenu } from '@/ui/Menu';
import { openPopover } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { News } from './News';

/** The avatar on the shelf and in a notebook, with everything about the account behind it. */
export function AccountButton({ size = 48, gap }: { size?: number; gap: number }) {
  const button = useRef<ViewInstance>(null);
  const user = useSession((s) => s.user);
  const unread = useLibrary((s) => s.notifications.filter((n) => !n.read).length);
  const news = unread === 0 ? '' : unread === 1 ? ', 1 new message' : `, ${unread} new messages`;
  return (
    <Press ref={button} tip={`Your account${news}`} aria-haspopup="menu" onPress={() => openAccountMenu(button.current!, unread)} style={{ borderRadius: 24, marginLeft: gap }}>
      <Avatar name={user?.name || user?.email || '?'} size={size} dot={unread > 0} />
    </Press>
  );
}

function openAccountMenu(anchor: ViewInstance, unread: number): void {
  openMenu(
    anchor,
    [
      { heading: useSession.getState().user?.email ?? '' },
      {
        label: 'News from Pip',
        icon: 'bell',
        hint: unread ? `${unread} new` : undefined,
        run: () => void openPopover(anchor, (close) => <News close={close} />, { name: 'News from Pip', align: 'end', width: Math.min(360, Dimensions.get('window').width - 20), onClose: () => void readNotifications() }),
      },
      { label: 'Scheduled tasks', icon: 'clock', run: openSchedules },
      { label: 'Settings', icon: 'settings', run: openSettings },
      'divider',
      { label: 'Sign out', icon: 'signOut', run: () => void leaveAccount() },
    ],
    { align: 'end', width: 250 },
  );
}
