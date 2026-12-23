import { changeItem, monthDay, type Day, type PlanEntry, type PlanItem } from '@frog/core';
import type { ViewInstance } from 'react-native';
import { changePlan, planNow } from '@/data/planner';
import { editPlan } from '@/dialogs/PlanItem';
import { openMenu } from '@/ui/Menu';
import type { Box, MenuItem } from '@/ui/overlay';
import { nearDays } from './Calendar';
import { deletePlan, moveTo, openDeleteMenu, skip } from './changes';

/** Everything that can be done with something in the planner. With `list`, it can also move to the top of it. */
export function openEntryMenu(anchor: ViewInstance | Box, entry: PlanEntry, today: Day, { list, align = 'end' }: { list?: PlanEntry[]; align?: 'start' | 'end' } = {}): void {
  const { item, day } = entry;
  const change = (to: Partial<PlanItem>) => void changePlan([changeItem(item, to, planNow())]);
  const once = !item.repeat;
  const top = list?.[0]?.item;
  const moves: MenuItem[] = nearDays(today)
    .filter((d) => once && d.day !== day)
    .map((d) => ({ label: d.day === today ? 'Do it today' : `Move to ${d.label.toLowerCase()}`, icon: 'calendar', hint: d.day === today ? undefined : d.hint, run: () => moveTo([item], d.day, today) }));
  openMenu(
    anchor,
    [
      once && day !== null && { label: item.frog ? 'Not the frog anymore' : day === today ? 'Make it today’s frog' : 'Make it the frog of the day', icon: 'frog', run: () => change(item.frog ? { frog: false } : { frog: true, check: true }) },
      top && top.id !== item.id && { label: 'Move to the top', icon: 'arrowUp', run: () => change({ order: top.order - 1 }) },
      ...moves,
      once && day !== null && { label: 'Move to someday', icon: 'cloud', run: () => moveTo([item], null, today) },
      !once && day !== null && { label: `Skip ${monthDay(day, today)}`, icon: 'close', run: () => skip(entry, today) },
      'divider',
      { label: 'Edit', icon: 'pen', run: () => editPlan(entry) },
      { label: 'Delete', icon: 'trash', danger: true, run: () => (once || day === null ? deletePlan(item) : openDeleteMenu(anchor, entry, today)) },
    ],
    { align, width: 312 },
  );
}
