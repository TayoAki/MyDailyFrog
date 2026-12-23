import { clockLabel, DAY_NAMES, LONG_DAYS, LONG_MONTHS, MONTH_NAMES, ordinal } from './time';
import type { Id } from './types';

/**
 * A day on the calendar, such as "2026-12-24". It has no time zone, so a plan stays on its day wherever somebody goes.
 * Written like this, days can be compared with < and >.
 */
export type Day = string;

export interface PlanRepeat {
  every: 'day' | 'week' | 'month' | 'year';
  /** 1 is every week, 2 is every other week. */
  gap: number;
  /** Weekdays it falls on, 0 is Sunday. Only for weeks. */
  days: number[];
  /** The last day it can fall on. */
  until: Day | null;
}

/** Something in the planner. */
export interface PlanItem {
  id: Id;
  title: string;
  note: string;
  /** Null means someday. If it repeats, this is the first day. */
  date: Day | null;
  /** Minutes after midnight, or null when any time of the day will do. */
  minute: number | null;
  /** How many minutes it takes. */
  length: number | null;
  repeat: PlanRepeat | null;
  /** Days it does not fall on, although it repeats. */
  skip: Day[];
  /** Something to tick off. An appointment is not: it is simply over when it is over. */
  check: boolean;
  /** The one thing that matters most on its day. */
  frog: boolean;
  /** Minutes before the start, or null for no reminder. */
  remind: number | null;
  /** The page it is about. */
  notebookId: Id | null;
  pageId: Id | null;
  /** Its place among the things of a day. */
  order: number;
  createdAt: number;
  /** Last change to anything above. */
  updatedAt: number;
  /** When it was ticked off, by day, or as "once" if it does not repeat. Below zero: when the tick was taken back. */
  ticks: Record<string, number>;
}

/** What two devices tell each other through the server. */
export interface PlanChanges {
  rev: number;
  /** True when this is the whole planner, not a difference. */
  full: boolean;
  /** Where the pages for single days are. The notebook itself is made with the first page. */
  notebookId: Id;
  items: PlanItem[];
  deleted: Id[];
}

export type PlanOp = { op: 'item'; item: PlanItem } | { op: 'item.delete'; id: Id; at: number };

export const PLAN_LIMITS = { title: 300, note: 5000, items: 20_000 } as const;

// Days

const DAY_MS = 86_400_000;
const pad = (n: number): string => String(n).padStart(2, '0');

/** Days since 1970. */
export const dayNumber = (day: Day): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY_MS;
export const dayFrom = (number: number): Day => new Date(number * DAY_MS).toISOString().slice(0, 10);

/** The day it is at this moment, on the clock of this device. */
export function dayOf(at: number | Date = Date.now()): Day {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The moment when a clock of this device shows this day and minute. */
export const momentOf = (day: Day, minute = 0): number => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), 0, minute).getTime();

export function isDay(value: unknown): value is Day {
  return typeof value === 'string' && /^(19|2[01])\d\d-\d\d-\d\d$/.test(value) && dayFrom(dayNumber(value)) === value;
}

export const addDays = (day: Day, days: number): Day => dayFrom(dayNumber(day) + days);
export const daysBetween = (from: Day, to: Day): number => dayNumber(to) - dayNumber(from);

/** 0 is Sunday. The first day of 1970 was a Thursday. */
const weekdayAt = (number: number): number => (((number + 4) % 7) + 7) % 7;
export const weekdayOf = (day: Day): number => weekdayAt(dayNumber(day));

const lastOf = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The same day some months later. Short months use their last day. */
export function addMonths(day: Day, months: number): Day {
  const [y, m, d] = parts(day);
  const at = y * 12 + (m - 1) + months;
  const year = Math.floor(at / 12);
  const month = at - year * 12 + 1;
  return `${year}-${pad(month)}-${pad(Math.min(d, lastOf(year, month)))}`;
}

const parts = (day: Day): [y: number, m: number, d: number] => [Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))];

/** The first day of the week that `day` is in. `first` is the weekday that weeks start with. */
export const weekStart = (day: Day, first: number): Day => addDays(day, -((weekdayOf(day) - first + 7) % 7));

export function weekDays(day: Day, first: number): Day[] {
  const from = dayNumber(weekStart(day, first));
  return Array.from({ length: 7 }, (_, i) => dayFrom(from + i));
}

/** All days of the weeks that a month touches, as a wall calendar shows them. */
export function monthDays(day: Day, first: number): Day[] {
  const [y, m] = parts(day);
  const from = dayNumber(weekStart(`${day.slice(0, 8)}01`, first));
  const to = dayNumber(weekStart(`${day.slice(0, 8)}${pad(lastOf(y, m))}`, first)) + 6;
  return Array.from({ length: to - from + 1 }, (_, i) => dayFrom(from + i));
}

export const sameMonth = (a: Day, b: Day): boolean => a.slice(0, 7) === b.slice(0, 7);

/** "Dec 24", with the year when it is not the one of `today`. */
export function dateLabel(day: Day, today: Day): string {
  const [y, m, d] = parts(day);
  return `${MONTH_NAMES[m - 1]} ${d}${day.slice(0, 4) === today.slice(0, 4) ? '' : `, ${y}`}`;
}

/** "Today", "Tomorrow", "Yesterday" or "Thu, Dec 24". */
export function dayLabel(day: Day, today: Day): string {
  const away = daysBetween(today, day);
  if (away === 0) return 'Today';
  if (away === 1) return 'Tomorrow';
  if (away === -1) return 'Yesterday';
  return `${DAY_NAMES[weekdayOf(day)]}, ${dateLabel(day, today)}`;
}

/** "Thursday, December 24", with the year when it is not the one of `today`. */
export function longDay(day: Day, today: Day): string {
  const [y, m, d] = parts(day);
  return `${LONG_DAYS[weekdayOf(day)]}, ${LONG_MONTHS[m - 1]} ${d}${day.slice(0, 4) === today.slice(0, 4) ? '' : `, ${y}`}`;
}

/** "December 24", with the year when it is not the one of `today`. */
export const monthDay = (day: Day, today: Day): string => longDay(day, today).replace(/^\w+, /, '');

export const monthLabel = (day: Day): string => `${LONG_MONTHS[parts(day)[1] - 1]} ${day.slice(0, 4)}`;

/** "December 21 – 27" or "Dec 28 – Jan 3", with a year when it is not the one of `today`. */
export function weekLabel(day: Day, first: number, today: Day): string {
  const from = weekStart(day, first);
  const to = addDays(from, 6);
  const [y, m, d] = parts(from);
  const [y2, m2, d2] = parts(to);
  const year = to.slice(0, 4) === today.slice(0, 4) || y === Number(today.slice(0, 4)) ? '' : `, ${y2}`;
  if (m === m2) return `${LONG_MONTHS[m - 1]} ${d} – ${d2}${year}`;
  return `${MONTH_NAMES[m - 1]} ${d} – ${MONTH_NAMES[m2 - 1]} ${d2}${year}`;
}

// Repeating

/** Weeks that repeat are counted from Monday, whatever day the calendar starts with. */
const mondayBefore = (number: number): number => number - ((weekdayAt(number) + 6) % 7);

type Dated = Pick<PlanItem, 'date' | 'repeat' | 'skip'>;

export function fallsOn({ date, repeat, skip }: Dated, day: Day): boolean {
  if (!date || day < date) return false;
  if (!repeat) return day === date;
  if ((repeat.until && day > repeat.until) || skip.includes(day)) return false;
  const gap = Math.max(1, repeat.gap);
  const start = dayNumber(date);
  const at = dayNumber(day);
  if (repeat.every === 'day') return (at - start) % gap === 0;
  if (repeat.every === 'week') {
    if (repeat.days.length ? !repeat.days.includes(weekdayAt(at)) : weekdayAt(at) !== weekdayAt(start)) return false;
    return ((mondayBefore(at) - mondayBefore(start)) / 7) % gap === 0;
  }
  const [y, m, d] = parts(date);
  const [y2, m2, d2] = parts(day);
  if (d2 !== Math.min(d, lastOf(y2, m2))) return false;
  return repeat.every === 'month' ? ((y2 - y) * 12 + m2 - m) % gap === 0 : m2 === m && (y2 - y) % gap === 0;
}

/** The first day on or after `from` that it falls on. */
export function nextDay(item: Dated, from: Day): Day | null {
  if (!item.date) return null;
  if (!item.repeat) return item.date >= from ? item.date : null;
  const start = dayNumber(from > item.date ? from : item.date);
  // Leap days come back after 8 years at the most.
  const far = item.repeat.every === 'year' ? 366 * 8 * Math.max(1, item.repeat.gap) : 800 * Math.max(1, item.repeat.gap);
  for (let i = 0; i <= far; i++) {
    const day = dayFrom(start + i);
    if (item.repeat.until && day > item.repeat.until) return null;
    if (fallsOn(item, day)) return day;
  }
  return null;
}

const WORKDAYS = [1, 2, 3, 4, 5];
const same = (a: number[], b: number[]): boolean => a.length === b.length && a.every((n) => b.includes(n));
export const isWorkdays = (repeat: PlanRepeat): boolean => repeat.every === 'week' && repeat.gap === 1 && same(repeat.days, WORKDAYS);

const list = (words: string[]): string => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** "Every weekday", "Every Mon and Wed until May 8", "Every 2 weeks on Tuesday", "Every month on the 24th". */
export function planRepeatLabel(repeat: PlanRepeat, date: Day, today: Day): string {
  const { every, gap } = repeat;
  const until = repeat.until ? ` until ${dateLabel(repeat.until, today)}` : '';
  const each = gap > 1 ? `Every ${gap} ${every}s` : `Every ${every}`;
  if (every === 'day') return each + until;
  if (isWorkdays(repeat)) return `Every weekday${until}`;
  if (every === 'week') {
    // In the order of a week that starts on Monday.
    const days = (repeat.days.length ? [...repeat.days] : [weekdayOf(date)]).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const names = list(days.map((d) => (days.length > 1 ? DAY_NAMES : LONG_DAYS)[d]!));
    if (days.length === 7) return (gap > 1 ? `${each} on all days` : 'Every day') + until;
    return (gap > 1 ? `${each} on ${names}` : `Every ${names}`) + until;
  }
  const [, m, d] = parts(date);
  return `${each} on ${every === 'month' ? `the ${ordinal(d)}` : `${MONTH_NAMES[m - 1]} ${d}`}${until}`;
}

/** 90 → "1 h 30 min". */
export function lengthLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min';
}

/** "3:00 PM", or "3:00 – 4:30 PM" when it is known how long it takes. */
export function spanLabel(minute: number, length: number | null): string {
  if (!length) return clockLabel(minute);
  const from = clockLabel(minute);
  const to = clockLabel((minute + length) % 1440);
  return `${from.slice(-2) === to.slice(-2) && minute + length < 1440 ? from.slice(0, -3) : from} – ${to}`;
}

/** "Tomorrow, 3:00 PM", "Every weekday, 8:00 AM", "Someday". */
export function planWhen(item: Pick<PlanItem, 'date' | 'minute' | 'length' | 'repeat'>, today: Day): string {
  if (!item.date) return 'Someday';
  const day = item.repeat ? planRepeatLabel(item.repeat, item.date, today) : dayLabel(item.date, today);
  return item.minute === null ? day : `${day}, ${spanLabel(item.minute, item.length)}`;
}

/** "10 min before". */
export function remindLabel(minutes: number | null): string {
  if (minutes === null) return 'No reminder';
  if (minutes === 0) return 'When it starts';
  if (minutes === 1440) return 'The day before';
  if (minutes % 60 === 0) return minutes === 60 ? '1 hour before' : `${minutes / 60} hours before`;
  return `${minutes} min before`;
}

// Ticking off

const tickKey = (item: Pick<PlanItem, 'repeat'>, day: Day | null): string => (item.repeat && day ? day : 'once');

export const isDone = (item: PlanItem, day: Day | null): boolean => (item.ticks[tickKey(item, day)] ?? 0) > 0;

/** A tick is not a change to the thing itself, so it does not get in the way of one made on another device. */
export function tickItem(item: PlanItem, day: Day | null, on: boolean, now: number): PlanItem {
  const key = tickKey(item, day);
  // Clocks of two devices differ a little. A new tick always counts for more than the one before it.
  const at = Math.max(now, Math.abs(item.ticks[key] ?? 0) + 1);
  return { ...item, ticks: { ...item.ticks, [key]: on ? at : -at } };
}

/** Changes a thing. What was ticked off stays ticked off when it starts or stops repeating. */
export function changeItem(item: PlanItem, change: Partial<Omit<PlanItem, 'id' | 'ticks' | 'createdAt' | 'updatedAt'>>, now: number): PlanItem {
  const next: PlanItem = { ...item, ...change, updatedAt: Math.max(now, item.updatedAt + 1) };
  if (!item.repeat && next.repeat && next.date && isDone(item, null)) next.ticks = tickItem(next, next.date, true, now).ticks;
  if (item.repeat && !next.repeat && item.date) next.ticks = isDone(item, item.date) ? tickItem(next, null, true, now).ticks : next.ticks;
  return next;
}

/** Two versions of the same thing in one: the newer words, and for each day the newer tick. */
export function mergeItems(mine: PlanItem, arriving: PlanItem): PlanItem {
  const ticks = { ...mine.ticks };
  for (const [day, at] of Object.entries(arriving.ticks)) if (Math.abs(at) > Math.abs(ticks[day] ?? 0)) ticks[day] = at;
  return { ...(arriving.updatedAt >= mine.updatedAt ? arriving : mine), ticks };
}

/** Takes a change back. It counts as a new one, so that other devices take it back as well. */
export function restoreItem(before: PlanItem, now: PlanItem | undefined, at: number): PlanItem {
  const ticks = { ...before.ticks };
  for (const key of Object.keys({ ...before.ticks, ...now?.ticks })) {
    const newest = now?.ticks[key] ?? before.ticks[key]!;
    const done = (before.ticks[key] ?? 0) > 0;
    ticks[key] = newest > 0 === done ? newest : Math.max(at, Math.abs(newest) + 1) * (done ? 1 : -1);
  }
  return { ...before, ticks, updatedAt: Math.max(at, (now ?? before).updatedAt + 1) };
}

// Looking at days

/** Something on a certain day. */
export interface PlanEntry {
  item: PlanItem;
  /** Null for someday. */
  day: Day | null;
  done: boolean;
}

export interface DayPlan {
  /** The one thing that matters most. If it has a time, it is in `timed` as well. */
  frog: PlanEntry | null;
  /** By time. */
  timed: PlanEntry[];
  /** What can be done at any time of the day, without the frog. */
  todos: PlanEntry[];
}

const byPlace = (a: PlanEntry, b: PlanEntry): number => a.item.order - b.item.order || a.item.createdAt - b.item.createdAt || (a.item.id < b.item.id ? -1 : 1);
const byTime = (a: PlanEntry, b: PlanEntry): number => a.item.minute! - b.item.minute! || (b.item.length ?? 0) - (a.item.length ?? 0) || byPlace(a, b);

/** Two devices can choose a frog at the same time. One for this day alone counts for more, then the newer one. */
const frogger = (a: PlanEntry, b: PlanEntry): number => Number(a.item.repeat !== null) - Number(b.item.repeat !== null) || b.item.updatedAt - a.item.updatedAt || (a.item.id < b.item.id ? -1 : 1);

export function planOf(entries: PlanEntry[]): DayPlan {
  const frog = entries.filter((e) => e.item.frog).sort(frogger)[0] ?? null;
  return {
    frog,
    timed: entries.filter((e) => e.item.minute !== null).sort(byTime),
    todos: entries.filter((e) => e.item.minute === null && e !== frog).sort(byPlace),
  };
}

const NOTHING: DayPlan = { frog: null, timed: [], todos: [] };

/** What is on each day from `from` to `to`. Days with nothing are left out. */
export function planBetween(items: Iterable<PlanItem>, from: Day, to: Day): Map<Day, DayPlan> {
  const days = new Map<Day, PlanEntry[]>();
  const put = (item: PlanItem, day: Day) => {
    const entry: PlanEntry = { item, day, done: isDone(item, day) };
    const there = days.get(day);
    if (there) there.push(entry);
    else days.set(day, [entry]);
  };
  const last = dayNumber(to);
  for (const item of items) {
    if (!item.date || item.date > to) continue;
    if (!item.repeat) {
      if (item.date >= from) put(item, item.date);
      continue;
    }
    for (let n = dayNumber(item.date > from ? item.date : from); n <= last; n++) {
      const day = dayFrom(n);
      if (fallsOn(item, day)) put(item, day);
    }
  }
  return new Map([...days].map(([day, entries]) => [day, planOf(entries)]));
}

export const planOn = (items: Iterable<PlanItem>, day: Day): DayPlan => planBetween(items, day, day).get(day) ?? NOTHING;

/** Everything on a day that can be ticked off, and how much of it is done. */
export function progress(plan: DayPlan): { done: number; all: number } {
  const own = new Set([...(plan.frog ? [plan.frog] : []), ...plan.timed.filter((e) => e.item.check), ...plan.todos]);
  return { done: [...own].filter((e) => e.done).length, all: own.size };
}

/** What was planned for an earlier day and never ticked off. Things that repeat come back by themselves. */
export function leftOver(items: Iterable<PlanItem>, today: Day): PlanEntry[] {
  const out: PlanEntry[] = [];
  for (const item of items) if (item.date && item.date < today && item.check && !item.repeat && !isDone(item, null)) out.push({ item, day: item.date, done: false });
  return out.sort((a, b) => (a.day! < b.day! ? -1 : a.day! > b.day! ? 1 : byPlace(a, b)));
}

export function someday(items: Iterable<PlanItem>): PlanEntry[] {
  const out: PlanEntry[] = [];
  for (const item of items) if (!item.date) out.push({ item, day: null, done: isDone(item, null) });
  return out.sort(byPlace);
}

// Reminders

/** Somebody wants to hear about something at a certain moment. */
export interface PlanReminder {
  item: PlanItem;
  /** The day it falls on. The reminder can come before that. */
  day: Day;
  at: number;
}

/** The next reminders after a moment, at most this many days ahead. What is done needs none. */
export function nextReminders(items: Iterable<PlanItem>, after: number, days: number, max: number): PlanReminder[] {
  const out: PlanReminder[] = [];
  const today = dayOf(after);
  for (const item of items) {
    const { date, minute, remind } = item;
    if (!date || minute === null || remind === null) continue;
    const put = (day: Day) => {
      const at = momentOf(day, minute - remind);
      if (at > after && !isDone(item, day)) out.push({ item, day, at });
    };
    const last = addDays(today, days + Math.ceil(remind / 1440));
    if (!item.repeat) {
      if (date >= today && date <= last) put(date);
      continue;
    }
    for (let n = dayNumber(date > today ? date : today); n <= dayNumber(last); n++) if (fallsOn(item, dayFrom(n))) put(dayFrom(n));
  }
  return out.sort((a, b) => a.at - b.at || byPlace({ item: a.item, day: a.day, done: false }, { item: b.item, day: b.day, done: false })).slice(0, max);
}

/** "Today at 3:00 PM". A reminder can arrive late, so it does not say how many minutes are left. */
export const reminderLabel = ({ item, day, at }: PlanReminder): string => `${dayLabel(day, dayOf(at))} at ${clockLabel(item.minute!)}`;

/** Things that start when they start: how tall one is that has no length. */
export const SHORT = 30;

export interface TimeBox {
  entry: PlanEntry;
  from: number;
  to: number;
  /** Things at the same time share the width. */
  column: number;
  columns: number;
}

/** Puts the things of a day side by side where they overlap. */
export function timeBoxes(timed: PlanEntry[]): TimeBox[] {
  const boxes = timed.map((entry): TimeBox => ({ entry, from: entry.item.minute!, to: Math.min(1440, entry.item.minute! + Math.max(SHORT, entry.item.length ?? 0)), column: 0, columns: 1 }));
  let group: TimeBox[] = [];
  let end = -1;
  const close = () => {
    const columns = Math.max(0, ...group.map((b) => b.column + 1));
    for (const b of group) b.columns = columns;
    group = [];
  };
  for (const box of boxes) {
    if (box.from >= end) close();
    // The first column that is free again.
    const taken = new Set(group.filter((b) => b.to > box.from).map((b) => b.column));
    while (taken.has(box.column)) box.column++;
    group.push(box);
    end = Math.max(group.length > 1 ? end : -1, box.to);
  }
  close();
  return boxes;
}

// Making things

/** What somebody has said about something to plan. Left out means that they did not say. */
export interface PlanWords {
  title: string;
  date?: Day | null;
  minute?: number;
  length?: number;
  repeat?: PlanRepeat;
  frog?: boolean;
  check?: boolean;
  note?: string;
}

/** Something new for the planner. Things with a time are appointments unless somebody says otherwise. */
export function newPlanItem(words: PlanWords, base: { id: Id; date: Day | null; order: number; now: number; remind?: number | null }): PlanItem {
  const date = words.date === undefined ? base.date : words.date;
  const minute = date === null ? null : (words.minute ?? null);
  const repeat = date === null ? null : (words.repeat ?? null);
  const item: PlanItem = {
    id: base.id,
    title: words.title.trim().slice(0, PLAN_LIMITS.title),
    note: (words.note ?? '').slice(0, PLAN_LIMITS.note),
    date,
    minute,
    length: words.length ?? null,
    repeat,
    skip: [],
    check: words.check ?? (minute === null || Boolean(words.frog)),
    frog: words.frog ?? false,
    remind: minute === null ? null : (base.remind ?? null),
    notebookId: null,
    pageId: null,
    order: base.order,
    createdAt: base.now,
    updatedAt: base.now,
    ticks: {},
  };
  // Something that repeats starts on a day it falls on.
  if (item.repeat && item.date) item.date = nextDay(item, item.date) ?? item.date;
  return item;
}

/** What Pip suggests for the planner. Nothing is planned before somebody says so. */
export interface PlanDraft {
  title: string;
  items: PlanDraftItem[];
}

export interface PlanDraftItem extends Required<Omit<PlanWords, 'minute' | 'length' | 'repeat'>> {
  /** Set for something that is in the planner already and should move or change. */
  id: Id | null;
  date: Day | null;
  minute: number | null;
  length: number | null;
  repeat: PlanRepeat | null;
}

/** Turns a suggestion into things for the planner. Those that exist already keep everything Pip did not speak about. */
export function acceptDraft(
  draft: PlanDraft,
  at: { find: (id: Id) => PlanItem | undefined; order: number; now: number; remind: number | null; newId: () => Id },
): PlanItem[] {
  return draft.items.map((d, i) => {
    const known = d.id ? at.find(d.id) : undefined;
    // Something that repeats stays as it is. What Pip wants instead comes next to it.
    if (known && !known.repeat) {
      const minute = d.date === null ? null : d.minute;
      return changeItem(
        known,
        {
          title: d.title.trim().slice(0, PLAN_LIMITS.title) || known.title,
          note: d.note.slice(0, PLAN_LIMITS.note) || known.note,
          date: d.date,
          minute,
          length: d.length ?? known.length,
          repeat: d.date === null ? null : d.repeat,
          check: known.check || d.check || minute === null,
          frog: d.frog,
          remind: minute === null ? null : (known.remind ?? at.remind),
        },
        at.now,
      );
    }
    const { id: _id, minute, length, repeat, ...words } = d;
    return newPlanItem(
      { ...words, minute: minute ?? undefined, length: length ?? undefined, repeat: repeat ?? undefined },
      { id: at.newId(), date: d.date, order: at.order + i, now: at.now, remind: at.remind },
    );
  });
}

/** Things that were the frog of the same day before. A day has only one. */
export function formerFrogs(items: Iterable<PlanItem>, frog: PlanItem, now: number): PlanItem[] {
  if (!frog.frog || !frog.date || frog.repeat) return [];
  return [...items].filter((i) => i.id !== frog.id && i.frog && !i.repeat && i.date === frog.date).map((i) => changeItem(i, { frog: false }, now));
}
