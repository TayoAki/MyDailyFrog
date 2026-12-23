import { newId, type Id, type LiveEvent, type NewNotebook, type Notification, type NotebookSummary } from '@frog/core';
import NetInfo from '@react-native-community/netinfo';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';
import { load, save } from '@/lib/kv';
import { freeConnection } from '@/lib/network';
import { api, ApiError, fileUrl, type Remote } from './api';
import { loadPlaces } from '@/editor/places';
import { fetchFiles, openFiles } from './files';
import { Live } from './live';
import { forgetNotebook, Notebook, stored, unsentNotebooks } from './notebook';
import { closePlanners, forgetPlanner, openPlanner, pokePlanner, storePlanners, syncPlanner } from './planner';
import { onSession, remote, setOwn, useSession, type OwnServer, type Place } from './session';

export interface ShelfItem extends NotebookSummary {
  place: Place;
}

interface Library {
  /** What this device remembers of the shelf has been read. */
  opened: boolean;
  items: ShelfItem[];
  /** False until there is something to show, from this device or from the server. */
  loaded: boolean;
  offline: boolean;
  /** The person's own server did not answer or refused the token. */
  ownProblem: string | null;
  notifications: Notification[];
}

const NOTHING: Library = { opened: false, items: [], loaded: false, offline: false, ownProblem: null, notifications: [] };
export const useLibrary = create<Library>(() => NOTHING);
const { getState: get, setState: set } = useLibrary;

const store = () => void save({ 'shelf/items': get().items });
const setItems = (items: ShelfItem[]): void => {
  set({ items });
  store();
};
const patch = (id: Id, change: Partial<ShelfItem>): void => setItems(get().items.map((n) => (n.id === id ? { ...n, ...change } : n)));

export const placeOf = (id: Id): Place => get().items.find((n) => n.id === id)?.place ?? 'cloud';

// Open notebooks. Several parts of the app can use the same one, and it stays until its edits are sent.

const open = new Map<Id, { notebook: Notebook; users: number; opening: Promise<void> }>();
const lives = new Map<Place, Live>();

function watch(): void {
  for (const [place, live] of lives) live.watch([...open.keys()].filter((id) => placeOf(id) === place));
}

function onSummary(summary: NotebookSummary): void {
  const known = get().items.find((n) => n.id === summary.id);
  if (known) patch(summary.id, summary);
}

export function acquire(id: Id, from: Remote = remote(placeOf(id))): Notebook {
  let entry = open.get(id);
  if (!entry) {
    const notebook = new Notebook(id, from, onSummary);
    entry = { notebook, users: 0, opening: notebook.open() };
    open.set(id, entry);
    watch();
  } else if (entry.notebook.remote.link) {
    // Opened from a link before. Meanwhile the person may have signed in or put it on their shelf.
    entry.notebook.remote = from;
  }
  entry.users++;
  return entry.notebook;
}

export function release(id: Id): void {
  const entry = open.get(id);
  if (!entry || --entry.users > 0) return;
  void (async () => {
    await entry.opening;
    if (entry.notebook.unsent) await entry.notebook.sync();
    if (entry.users > 0) return;
    open.delete(id);
    watch();
    await entry.notebook.close();
    if (entry.notebook.state.status === 'missing') await forgetNotebook(id);
  })();
}

/** Opens a notebook and waits until it is there. It has to be given back with `release`. */
export async function openNotebook(id: Id): Promise<Notebook> {
  const notebook = acquire(id);
  await open.get(id)!.opening;
  return notebook;
}

/** Opens a notebook for a moment, for a change made from the shelf. */
export async function withNotebook(id: Id, run: (notebook: Notebook) => void): Promise<void> {
  run(await openNotebook(id));
  release(id);
}

// The shelf

let refreshing: Promise<void> | null = null;

export function refreshShelf(): Promise<void> {
  refreshing ??= pull().finally(() => (refreshing = null));
  return refreshing;
}

async function pull(): Promise<void> {
  const places: Place[] = useSession.getState().own ? ['cloud', 'own'] : ['cloud'];
  const answers = await Promise.all(places.map((p) => api.shelf(remote(p)).catch((e: ApiError) => e)));
  if (useSession.getState().phase !== 'in') return;
  let items = get().items.filter((n) => places.includes(n.place));
  places.forEach((place, i) => {
    const answer = answers[i]!;
    if (answer instanceof Error) return;
    const mine = new Map(items.map((n) => [n.id, n]));
    // Notebooks made while offline are not on the server yet.
    const waiting = items.filter((n) => n.place === place && n.rev === 0 && !answer.some((a) => a.id === n.id));
    items = [
      ...items.filter((n) => n.place !== place),
      ...waiting,
      ...answer.map((n) => {
        const known = mine.get(n.id);
        // A change that is still on its way, such as a new title, should not flicker back.
        const local = open.get(n.id)?.notebook;
        const keep = known && local?.unsent ? { title: known.title, cover: known.cover, updatedAt: Math.max(known.updatedAt, n.updatedAt) } : {};
        return { ...n, ...keep, place };
      }),
    ];
  });
  const own = answers[1];
  set({ loaded: true, offline: answers[0] instanceof ApiError && answers[0].offline, ownProblem: own instanceof Error ? own.message : null });
  setItems(items);
  for (const place of places) {
    const covers = items.flatMap((n) => (n.place === place && n.cover.image ? [n.cover.image] : []));
    void fetchFiles(covers, (id) => fileUrl(remote(place), id));
  }
  void fetchAhead();
}

/** How many notebooks a phone keeps up to date by itself. Others are kept once somebody opened them. */
const AHEAD = 30;
let ahead: Promise<void> | null = null;

/** Fetches what is new in the notebooks somebody used last, so that they also open without a connection. */
function fetchAhead(): Promise<void> {
  // Without a connection a browser cannot open the app, so there it would be of no use.
  if (Platform.OS === 'web') return Promise.resolve();
  return (ahead ??= (async () => {
    const { token } = useSession.getState();
    if (!(await freeConnection())) return;
    const last = get().items.filter((n) => !n.trashedAt && n.rev > 0).sort((a, b) => b.updatedAt - a.updatedAt);
    for (const { id, rev, place } of last.slice(0, AHEAD)) {
      if (useSession.getState().token !== token) return;
      if (open.has(id)) continue;
      const here = await stored(id);
      if (here && here.rev >= rev) {
        // Its pictures may be missing, for example because it was opened on mobile data.
        await fetchFiles(here.pictures, (file) => fileUrl(remote(place), file));
        continue;
      }
      const notebook = acquire(id);
      await open.get(id)!.opening;
      if ((notebook.state.summary?.rev ?? 0) < rev) await notebook.sync();
      const { saving } = notebook.state;
      release(id);
      if (saving === 'offline') return;
    }
  })().finally(() => (ahead = null)));
}

async function refreshNotifications(): Promise<void> {
  try {
    const own = useSession.getState().own;
    const lists = await Promise.all([api.notifications(remote('cloud')), own ? api.notifications(remote('own')).catch(() => []) : []]);
    set({ notifications: lists.flat().sort((a, b) => b.createdAt - a.createdAt) });
  } catch {
    // They will come with the next refresh.
  }
}

export async function readNotifications(): Promise<void> {
  if (!get().notifications.some((n) => !n.read)) return;
  set({ notifications: get().notifications.map((n) => ({ ...n, read: true })) });
  await Promise.all([api.readNotifications(remote('cloud')), useSession.getState().own ? api.readNotifications(remote('own')) : null]).catch(() => {});
}

type Notify = (note: { title: string; body: string; notebookId: Id | null; pageId: Id | null }) => void;
let notify: Notify = () => {};
/** Shows news from the server inside the app. */
export function onNotification(run: Notify): void {
  notify = run;
}

function onLive(place: Place, event: LiveEvent): void {
  switch (event.type) {
    case 'notebook':
      open.get(event.id)?.notebook.poke(event.rev);
      break;
    case 'shelf':
      void refreshShelf();
      break;
    case 'plan':
      pokePlanner(place, event.rev);
      break;
    case 'notification':
      notify(event);
      void refreshNotifications();
      break;
    case 'access':
      open.get(event.id)?.notebook.askAgain();
      break;
    case 'closed':
      open.get(event.id)?.notebook.askAgain();
      void refreshShelf();
      break;
  }
}

function connect(place: Place): void {
  lives.get(place)?.stop();
  lives.set(
    place,
    new Live(remote(place), (event) => onLive(place, event), () => {
      for (const { notebook } of open.values()) if (!notebook.remote.link) void notebook.sync();
      void syncPlanner(place);
      void refreshShelf();
      void refreshNotifications();
    }),
  );
  watch();
}

/** Something may have changed while nobody was looking. */
export function wake(): void {
  for (const live of lives.values()) live.wake();
  for (const { notebook } of open.values()) void notebook.sync();
  for (const place of lives.keys()) void syncPlanner(place);
  if (useSession.getState().phase === 'in') void refreshShelf();
}

export async function startLibrary(): Promise<void> {
  await Promise.all([openFiles(), loadPlaces()]).catch(() => {});
  onSession((event) => {
    if (event === 'in') return enter();
    for (const live of lives.values()) live.stop();
    lives.clear();
    const closing = [...[...open.values()].map(({ notebook }) => notebook.close()), closePlanners()];
    open.clear();
    set(NOTHING);
    return Promise.all(closing);
  });
  let active = true;
  const keep = () => {
    for (const { notebook } of open.values()) void notebook.writeDisk();
    storePlanners();
  };
  AppState.addEventListener('change', (state) => {
    if (state === 'active' && !active) wake();
    if (state === 'background') keep();
    active = state === 'active';
  });
  // Not every browser says that a tab goes to the background when it is closed.
  if (Platform.OS === 'web') window.addEventListener('pagehide', keep);
  let connected = true;
  NetInfo.addEventListener((state) => {
    const now = state.isConnected !== false;
    if (now && !connected) wake();
    connected = now;
  });
  // Where live updates cannot get through, for example behind a strict proxy, ask now and then.
  setInterval(() => {
    if (!active) return;
    for (const [id, { notebook }] of open) if (notebook.remote.link || !lives.get(placeOf(id))?.connected) void notebook.sync();
    for (const [place, live] of lives) if (!live.connected) void syncPlanner(place);
  }, 20_000);
}

async function enter(): Promise<void> {
  const places: Place[] = useSession.getState().own ? ['cloud', 'own'] : ['cloud'];
  const [items] = await Promise.all([load<ShelfItem[]>('shelf/items').catch(() => null), ...places.map(openPlanner)]);
  set(items && !get().loaded ? { items, loaded: true, opened: true } : { opened: true });
  places.forEach(connect);
  void refreshShelf();
  void refreshNotifications();
  for (const { id, link } of await unsentNotebooks()) {
    acquire(id, link ? { ...remote('cloud'), link } : undefined);
    release(id);
  }
}

// Changes from the shelf. They show at once and are taken back when the server refuses.

async function attempt(id: Id, change: Partial<ShelfItem>, run: (r: Remote) => Promise<unknown>): Promise<void> {
  const before = get().items;
  patch(id, change);
  try {
    await run(remote(placeOf(id)));
  } catch (error) {
    set({ items: before });
    store();
    throw error;
  }
}

export const setFavorite = (id: Id, favorite: boolean) => attempt(id, { favorite }, (r) => api.favorite(r, id, favorite));
export const setTrashed = (id: Id, on: boolean) => attempt(id, { trashedAt: on ? Date.now() : null }, (r) => api.trash(r, id, on));

export async function removeForever(id: Id): Promise<void> {
  await api.deleteForever(remote(placeOf(id)), id);
  setItems(get().items.filter((n) => n.id !== id));
  await forgetNotebook(id);
}

export async function leave(id: Id): Promise<void> {
  const r = remote(placeOf(id));
  const email = placeOf(id) === 'own' ? useSession.getState().own!.email : useSession.getState().user!.email;
  await api.removePerson(r, id, email);
  setItems(get().items.filter((n) => n.id !== id));
  await forgetNotebook(id);
}

export async function duplicate(id: Id): Promise<void> {
  const place = placeOf(id);
  // The copy is made on the server, so it has to know the latest edits.
  await open.get(id)?.notebook.sync();
  const copy = await api.duplicate(remote(place), id);
  setItems([{ ...copy, place }, ...get().items]);
}

/** New notebooks go to the person's own server when one is connected. */
export async function createNotebook(input: Omit<NewNotebook, 'id'>, { id = newId(), place = useSession.getState().own ? 'own' : 'cloud' }: { id?: Id; place?: Place } = {}): Promise<Notebook> {
  const { user } = useSession.getState();
  const full = { ...input, id };
  const notebook = new Notebook(full.id, remote(place), onSummary);
  const opening = notebook.begin(full, { id: user?.id ?? '', name: user?.name ?? '' });
  open.set(full.id, { notebook, users: 1, opening });
  setItems([{ ...notebook.state.summary!, place }, ...get().items]);
  watch();
  await opening;
  return notebook;
}

export async function joinLink(token: string): Promise<Id> {
  const notebook = await api.joinLink(remote('cloud'), token);
  if (!get().items.some((n) => n.id === notebook.id)) setItems([{ ...notebook, place: 'cloud' }, ...get().items]);
  return notebook.id;
}

export async function connectOwn(own: OwnServer): Promise<void> {
  const before = useSession.getState().own;
  if (before && (before.base !== own.base || before.email !== own.email)) await forgetPlanner('own');
  await setOwn(own);
  void openPlanner('own');
  connect('own');
  await refreshShelf();
}

/** The notebooks stay on that server. They only leave this shelf. */
export async function disconnectOwn(): Promise<void> {
  lives.get('own')?.stop();
  lives.delete('own');
  for (const n of get().items) if (n.place === 'own') await forgetNotebook(n.id);
  await forgetPlanner('own');
  await setOwn(null);
  set({ ownProblem: null });
  setItems(get().items.filter((n) => n.place !== 'own'));
}

/** Live updates for somebody who opened a shared link. */
export function followLink(r: Remote, notebook: Notebook): () => void {
  const live = new Live(
    r,
    (event) => {
      if (event.type === 'notebook') notebook.poke(event.rev);
      if (event.type === 'access' || event.type === 'closed') notebook.askAgain();
    },
    () => void notebook.sync(),
  );
  live.watch([notebook.id]);
  return () => live.stop();
}

/** How this device is named in the list of sessions. */
export const deviceName = (): string => (Platform.OS === 'web' ? 'Browser' : Platform.OS === 'ios' ? 'iPhone or iPad' : 'Android');
