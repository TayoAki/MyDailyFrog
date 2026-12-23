import { addDays, clockLabel, dayLabel, monthDay, type Day, type PlanEntry, type PlanItem } from '@frog/core';
import type { ViewInstance } from 'react-native';
import { moveItems, removePlan, skipDay } from '@/data/planner';
import { openPlan } from '@/lib/open';
import { openMenu } from '@/ui/Menu';
import { toast, type Box } from '@/ui/overlay';

// Changes that take something out of sight. Each says what happened, and how to take it back.

const undoable = (text: string, undo: () => void) => toast(text, { action: { label: 'Undo', run: undo } });

/** Says where something new went, for when that is out of sight. Several in a row take the place of each other. */
const added = (text: string, show?: () => void) => toast(text, { topic: 'added', action: show && { label: 'Show', run: show } });

/** For another day than the one on the screen. */
export function tellWhere({ title, date }: PlanItem, today: Day, show: (day: Day) => void = openPlan): void {
  if (date) added(`“${title}” is planned for ${dayLabel(date, today).replace(/^T/, 't')}.`, () => show(date));
  else added(`“${title}” is under Someday.`);
}

/** For further up or down on the same day. */
export function tellListed({ title, frog, minute }: PlanItem, show: () => void): void {
  added(`“${title}” is ${frog ? 'the frog of the day' : minute === null ? 'on your list' : `planned for ${clockLabel(minute)}`}.`, show);
}

export function moveTo(items: PlanItem[], day: Day | null, today: Day): void {
  const undo = moveItems(items, day);
  const where = day === null ? 'Someday' : day === today ? 'today' : day === addDays(today, 1) ? 'tomorrow' : monthDay(day, today);
  undoable(items.length === 1 ? `Moved to ${where}.` : `${items.length} things moved to ${where}.`, undo);
}

export function skip({ item, day }: PlanEntry, today: Day): void {
  undoable(`“${item.title}” is left out on ${monthDay(day!, today)}.`, skipDay(item, day!));
}

export function deletePlan(item: PlanItem): void {
  undoable(`“${item.title}” is deleted.`, removePlan(item));
}

/** What can go for something that repeats: one day of it, the rest of it, or all of it. */
export function openDeleteMenu(anchor: ViewInstance | Box, entry: PlanEntry, today: Day, after?: () => void): void {
  const { item, day } = entry;
  const on = monthDay(day!, today);
  const run = (change: () => void) => () => {
    change();
    after?.();
  };
  openMenu(
    anchor,
    [
      { heading: `Delete “${item.title}”` },
      { label: `Only on ${on}`, run: run(() => skip(entry, today)) },
      day! > item.date! && { label: `From ${on} on`, run: run(() => undoable(`“${item.title}” ends before ${on}.`, removePlan(item, day!))) },
      { label: 'Every time', danger: true, run: run(() => deletePlan(item)) },
    ],
    { align: 'end', width: 290 },
  );
}
