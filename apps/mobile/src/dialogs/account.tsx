import { api } from '@/data/api';
import { sendRest } from '@/data/library';
import { remote, setUser, signOut, useSession, type Place } from '@/data/session';
import { askText, confirm } from '@/ui/Dialog';
import { closeAll, toast } from '@/ui/overlay';

/** Sends what only this device has. Returns in words what did not reach the server. */
export async function leftHere(place?: Place): Promise<string> {
  const slow = setTimeout(() => toast('Sending your last changes…'), 500);
  const { notebooks, planner } = await sendRest(place).finally(() => clearTimeout(slow));
  return [notebooks ? (notebooks === 1 ? 'one notebook' : `${notebooks} notebooks`) : '', planner ? 'your planner' : ''].filter(Boolean).join(' and ');
}

let leaving = false;

export async function leaveAccount(): Promise<void> {
  if (leaving) return;
  leaving = true;
  const left = await leftHere().finally(() => (leaving = false));
  if (!left) {
    closeAll();
    await signOut();
    return;
  }
  confirm({
    title: 'Sign out anyway?',
    body: `Changes to ${left} have not reached the server yet. Signing out removes them from this device for good.`,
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
