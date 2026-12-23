import type { Account, ServerConfig } from '@frog/core';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { dropSpeech } from '@/data/files';
import { drop, keys, load, save } from '@/lib/kv';
import { getSecret, setSecret } from '@/lib/secret';
import { api, ApiError, whenSignedOut, type Remote } from './api';

/** "cloud" is the server people sign in to. "own" is a server they connected themselves. */
export type Place = 'cloud' | 'own';

export interface OwnServer {
  base: string;
  token: string;
  /** Account the token belongs to. */
  email: string;
}

interface Session {
  phase: 'starting' | 'out' | 'in';
  base: string;
  token: string | null;
  user: Account | null;
  own: OwnServer | null;
  config: ServerConfig | null;
}

/** Address of the server when nobody has chosen one. */
export function defaultBase(): string {
  const set = process.env.EXPO_PUBLIC_SERVER_URL?.replace(/\/+$/, '');
  if (set) return set;
  // The server hosts the finished web app itself.
  if (Platform.OS === 'web') return __DEV__ ? `http://${location.hostname}:8787` : location.origin;
  // While developing, the server runs next to the Expo dev server.
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:8787`;
}

export const useSession = create<Session>(() => ({ phase: 'starting', base: defaultBase(), token: null, user: null, own: null, config: null }));
const { getState: get, setState: set } = useSession;

export function remote(place: Place): Remote {
  const s = get();
  return place === 'own' && s.own ? { base: s.own.base, token: s.own.token } : { base: s.base, token: s.token };
}

/** Work that has to happen when somebody signs in or out, such as loading the shelf. */
type Listener = (event: 'in' | 'out') => void;
const listeners = new Set<Listener>();
export function onSession(run: Listener): () => void {
  listeners.add(run);
  return () => listeners.delete(run);
}
const tell = (event: 'in' | 'out') => listeners.forEach((l) => l(event));

export async function refreshConfig(): Promise<void> {
  try {
    set({ config: await api.config(remote('cloud')) });
  } catch {
    // Sign-in shows its own message when the server cannot be reached.
  }
}

export async function startSession(): Promise<void> {
  const [token, user, own, base] = await Promise.all([getSecret('frog.token'), load<Account>('session/user'), getSecret('frog.own'), load<string>('session/base')]);
  set({ base: base ?? defaultBase(), own: own ? (JSON.parse(own) as OwnServer) : null });
  void refreshConfig();
  if (!token || !user) {
    set({ phase: 'out' });
    return;
  }
  // The shelf opens from what is on the device. The server is asked in the background.
  set({ phase: 'in', token, user });
  tell('in');
  api.me(remote('cloud')).then(
    ({ user: fresh }) => setUser(fresh),
    () => {},
  );
}

export function setUser(user: Account): void {
  set({ user });
  void save({ 'session/user': user });
}

export async function signIn(token: string, user: Account): Promise<void> {
  // Notebooks of somebody else on this device are not ours to show.
  const before = await load<Account>('session/user');
  if (before && before.id !== user.id) await forget();
  await setSecret('frog.token', token);
  await save({ 'session/user': user, 'session/base': get().base });
  set({ phase: 'in', token, user });
  tell('in');
}

async function forget(): Promise<void> {
  await drop([...(await keys('nb/')), ...(await keys('shelf/')), 'session/user']);
  await dropSpeech().catch(() => {});
  await setSecret('frog.own', null);
}

export async function signOut(): Promise<void> {
  const cloud = remote('cloud');
  tell('out');
  set({ phase: 'out', token: null, user: null, own: null });
  await setSecret('frog.token', null);
  await forget();
  await api.signOut(cloud).catch(() => {});
}

export async function setBase(base: string): Promise<void> {
  set({ base, config: null });
  await save({ 'session/base': base });
  await refreshConfig();
}

export async function setOwn(own: OwnServer | null): Promise<void> {
  await setSecret('frog.own', own ? JSON.stringify(own) : null);
  set({ own });
}

/** "my-server.example" and "https://my-server.example/" both work. */
export function cleanBase(input: string): string | null {
  const text = input.trim().replace(/\/+$/, '');
  if (!text) return null;
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[\w-]+\.local\b)/.test(text);
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`);
    return url.hostname ? `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}` : null;
  } catch {
    return null;
  }
}

/** Finds out whether an address and token work, before anything is changed. */
export async function testServer(base: string, token: string): Promise<{ config: ServerConfig; own: OwnServer; notebooks: number }> {
  const r: Remote = { base, token };
  let config: ServerConfig;
  try {
    config = await api.config(r);
    if (!config.version) throw new Error();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw new ApiError('The server did not accept that access token.', 401, 'signed_out');
    throw new ApiError('No My Daily Frog server answered at that address.', 0, 'offline');
  }
  const { user, usage } = await api.me(r);
  return { config, own: { base, token, email: user.email }, notebooks: usage.notebooks };
}

whenSignedOut((r) => {
  const s = get();
  // The notebooks stay on the device, so nothing unsent is lost. They open again after signing in.
  if (s.phase === 'in' && r.token === s.token && r.base === s.base) {
    tell('out');
    set({ phase: 'out', token: null });
    void setSecret('frog.token', null);
  }
});
