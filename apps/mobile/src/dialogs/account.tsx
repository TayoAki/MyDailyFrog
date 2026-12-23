import { api } from '@/data/api';
import { unsentNotebooks } from '@/data/notebook';
import { plannerUnsent } from '@/data/planner';
import { remote, setUser, signOut, useSession } from '@/data/session';
import { askText, confirm } from '@/ui/Dialog';
import { closeAll } from '@/ui/overlay';

export async function leaveAccount(): Promise<void> {
  const { length } = await unsentNotebooks();
  const unsent = [length ? (length === 1 ? 'one notebook' : `${length} notebooks`) : '', plannerUnsent() ? 'your planner' : ''].filter(Boolean);
  if (!unsent.length) {
    closeAll();
    await signOut();
    return;
  }
  confirm({
    title: 'Sign out anyway?',
    body: `Changes to ${unsent.join(' and ')} have not reached the server yet. Signing out removes them from this device for good.`,
    action: 'Sign out',
    danger: true,
    run: async () => {
      closeAll();
      await signOut();
    },
  });
}

export function editProfile(): void {
  askText({
    title: 'Edit profile',
    label: 'Your name',
    value: useSession.getState().user?.name ?? '',
    action: 'Save',
    max: 80,
    run: async (name) => setUser((await api.updateMe(remote('cloud'), name)).user),
  });
}

export function deleteAccount(): void {
  const email = useSession.getState().user?.email ?? '';
  confirm({
    title: 'Delete your account?',
    body: `Every notebook you own will be deleted, also for people you share them with. This cannot be undone. Type ${email} to continue.`,
    action: 'Delete account',
    danger: true,
    typed: { label: 'Your email address', expect: email },
    run: async () => {
      await api.deleteMe(remote('cloud'), email);
      closeAll();
      await signOut();
    },
  });
}
