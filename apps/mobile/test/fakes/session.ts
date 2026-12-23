import { create } from 'zustand';
import type { Remote } from '../../src/data/api';
import type { OwnServer } from '../../src/data/session';

type Listener = (event: 'in' | 'out') => unknown;
const listeners = new Set<Listener>();
export function onSession(run: Listener): () => void {
  listeners.add(run);
  return () => listeners.delete(run);
}
/** Somebody signs in or out. */
export const tell = (event: 'in' | 'out'): Promise<unknown> => Promise.all([...listeners].map((run) => run(event)));

const remotes: Record<string, Remote> = {};
/** Says where a place is, such as "own". */
export function sendTo(place: string, to: Remote): void {
  remotes[place] = to;
}
export const remote = (place: string): Remote => remotes[place]!;

export const useSession = create<{ phase: 'in' | 'out'; token: string | null; user: { id: string; name: string } | null; own: OwnServer | null }>(() => ({ phase: 'in', token: null, user: null, own: null }));
export async function setOwn(own: OwnServer | null): Promise<void> {
  if (own) sendTo('own', { base: own.base, token: own.token });
  useSession.setState({ own });
}
