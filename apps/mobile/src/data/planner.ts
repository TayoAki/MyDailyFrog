import {
  acceptDraft,
  addDays,
  changeItem,
  dayOf,
  formerFrogs,
  isDone,
  newId,
  newPlanItem,
  nextDay,
  planOn,
  restoreItem,
  tickItem,
  type Day,
  type Id,
  type PlanDraft,
  type PlanEntry,
  type PlanItem,
  type PlanWords,
} from '@frog/core';
import { create } from 'zustand';
import { remote, type Place } from '@/data/session';
import { drop, keys } from '@/lib/kv';
import { PlanBook } from './planBook';

/** The planner as the app shows it: what is on the server somebody signs in to, and on their own server if there is one. */
export interface PlannerState {
  items: ReadonlyMap<Id, PlanItem>;
  /** False until there is something to show, from this device or from the server. */
  loaded: boolean;
  offline: boolean;
  /** Why a server did not take the last changes. */
  problem: string | null;
}

const NOTHING: PlannerState = { items: new Map(), loaded: false, offline: false, problem: null };
export const usePlanner = create<PlannerState>(() => NOTHING);
const items = () => usePlanner.getState().items;

const books = new Map<Place, PlanBook>();
let shown: ReadonlyMap<Id, PlanItem>[] = [];

function show(): void {
  const all = [...books.values()];
  const lists = all.map((b) => b.items);
  const changed = lists.length !== shown.length || lists.some((list, i) => list !== shown[i]);
  shown = lists;
  usePlanner.setState({
    ...(changed ? { items: lists.length === 1 ? lists[0]! : new Map(lists.flatMap((list) => [...list])) } : null),
    loaded: all.some((b) => b.loaded),
    offline: all.some((b) => b.saving === 'offline'),
    problem: all.find((b) => b.problem)?.problem ?? null,
  });
}

// Opening and closing. The library calls these, together with the same for notebooks.

/** Shows what this device has of a planner. The server is asked after that. */
export async function openPlanner(place: Place): Promise<void> {
  void books.get(place)?.close();
  const book = new PlanBook(`plan/${place}/`, remote(place), () => books.get(place) === book && show());
  books.set(place, book);
  await book.open();
  void book.sync();
}

export const syncPlanner = (place: Place): Promise<void> => books.get(place)?.sync() ?? Promise.resolve();
/** The same after what is on its way, which could still fail, or bring what was there before. */
export const refreshPlanner = (place: Place): Promise<void> => books.get(place)?.askAgain() ?? Promise.resolve();
export const pokePlanner = (place: Place, rev: number): void => books.get(place)?.poke(rev);
export const leavePlanners = (last: boolean): void => books.forEach((book) => book.leave(last));

export async function closePlanners(): Promise<void> {
  const closing = [...books.values()].map((book) => book.close());
  books.clear();
  shown = [];
  usePlanner.setState(NOTHING);
  await Promise.all(closing);
}

/** After somebody disconnected their own server. Everything stays there. */
export async function forgetPlanner(place: Place): Promise<void> {
  const book = books.get(place);
  await book?.close();
  books.delete(place);
  show();
  await drop(await keys(`plan/${place}/`));
}

const booksOf = (place?: Place): PlanBook[] => [...books].flatMap(([at, book]) => (!place || at === place ? [book] : []));
export const plannerUnsent = (place?: Place): boolean => booksOf(place).some((book) => book.unsent);
/** Sends what has not reached the server yet. */
export const sendPlans = (place?: Place): Promise<unknown> => Promise.all(booksOf(place).map((book) => book.send()));

/** Like new notebooks, new plans go to somebody's own server when one is connected. */
export function homeBook(): PlanBook | null {
  const own = books.get('own');
  return (own && !own.missing ? own : books.get('cloud')) ?? null;
}

export const homePlace = (): Place => (homeBook() === books.get('cloud') ? 'cloud' : 'own');

// Changing things

let clock = 0;
/** Later than any change made here before. */
export const planNow = (): number => (clock = Math.max(Date.now(), clock + 1));

function put(next: PlanItem[], gone: Id[]): void {
  for (const book of books.values()) {
    const mine = next.filter((item) => (book.items.has(item.id) ? true : book === homeBook() && ![...books.values()].some((other) => other.items.has(item.id))));
    const out = gone.filter((id) => book.items.has(id));
    if (mine.length || out.length) book.put(mine, out);
  }
}

/** Adds or changes things, and takes out others. Returns a way to take that back. */
export function changePlan(next: PlanItem[], gone: Id[] = []): () => void {
  const before = items();
  const all = new Map(next.map((item) => [item.id, item]));
  // A day has one frog.
  for (const item of next) for (const former of formerFrogs(before.values(), item, planNow())) if (!all.has(former.id)) all.set(former.id, former);
  const ids = [...all.keys(), ...gone];
  put([...all.values()], gone);
  return () => {
    const at = planNow();
    const now = items();
    put(
      ids.flatMap((id) => (before.has(id) ? [restoreItem(before.get(id)!, now.get(id), at)] : [])),
      ids.filter((id) => !before.has(id)),
    );
  };
}

/** Minutes before something starts, unless somebody chose otherwise. */
export const REMIND = 10;

const nextOrder = (): number => {
  let last = 0;
  for (const item of items().values()) last = Math.max(last, item.order);
  return last + 1;
};

export function addToPlan(words: PlanWords, date: Day | null): PlanItem {
  const item = newPlanItem(words, { id: newId(), date, order: nextOrder(), now: planNow(), remind: REMIND });
  changePlan([item]);
  return item;
}

/** Puts what Pip suggests in the planner. */
export function acceptPlan(draft: PlanDraft): () => void {
  const known = items();
  return changePlan(acceptDraft(draft, { find: (id) => known.get(id), order: nextOrder(), now: planNow(), remind: REMIND, newId: () => newId() }));
}

/** Plans things for another day, or for someday. What is too late for its time today can be done at any time. */
export function moveItems(list: PlanItem[], date: Day | null): () => void {
  const now = new Date();
  const today = dayOf(now);
  let frog = date !== null && planOn(items().values(), date).frog === null;
  return changePlan(
    list.map((item) => {
      const late = date === null || (date === today && item.minute !== null && item.minute <= now.getHours() * 60 + now.getMinutes());
      const keep = item.frog && frog;
      if (keep) frog = false;
      return changeItem(item, { date, frog: keep, ...(late ? { minute: null, remind: null, check: true } : null) }, planNow());
    }),
  );
}

/** Ticks something off, or takes the tick back. What was meant for another day and gets done now belongs to `today`. */
export function tick({ item, day }: PlanEntry, on: boolean, today?: Day): void {
  if (on && today && !item.repeat && item.date !== today) moveItems([item], today);
  const now = items().get(item.id) ?? item;
  changePlan([tickItem(now, day, on, planNow())]);
}

/** What somebody can say about something in the planner. */
export type PlanForm = Pick<PlanItem, 'title' | 'note' | 'date' | 'minute' | 'length' | 'repeat' | 'check' | 'frog' | 'remind' | 'notebookId' | 'pageId'>;

/** Something that repeats starts on a day it falls on. */
const started = <I extends PlanForm>(form: I): I => (form.repeat && form.date ? { ...form, date: nextDay({ ...form, skip: [] }, form.date) ?? form.date } : form);

/**
 * Adds something, or changes what is there. With `only`, something that repeats stays as it is on all other days,
 * and this one day gets a version of its own.
 */
export function savePlan(form: PlanForm, item: PlanItem | null, only: Day | null = null): { item: PlanItem; undo: () => void } {
  const at = planNow();
  if (item && !only) {
    const next = changeItem(item, { ...started(form), skip: form.repeat ? item.skip : [] }, at);
    return { item: next, undo: changePlan([next]) };
  }
  const fresh: PlanItem = { ...started(form), skip: [], id: newId(), order: item?.order ?? nextOrder(), createdAt: at, updatedAt: at, ticks: {} };
  if (!item || !only) return { item: fresh, undo: changePlan([fresh]) };
  const next = isDone(item, only) ? tickItem(fresh, null, true, at) : fresh;
  return { item: next, undo: changePlan([next, changeItem(item, { skip: [...item.skip, only] }, at)]) };
}

/** Leaves out one day of something that repeats. */
export const skipDay = (item: PlanItem, day: Day): (() => void) => changePlan([changeItem(item, { skip: [...item.skip, day] }, planNow())]);

/** Deletes something, or with `from` only what is left of something that repeats. */
export function removePlan(item: PlanItem, from?: Day): () => void {
  if (from && item.repeat && item.date && from > item.date) return changePlan([changeItem(item, { repeat: { ...item.repeat, until: addDays(from, -1) } }, planNow())]);
  return changePlan([], [item.id]);
}
