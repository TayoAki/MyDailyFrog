import { fitText } from './elements';
import { dayNumber, isDay, weekdayOf, type Day, type DayPlan, type PlanEntry } from './plan';
import { measure } from './text';
import { colors } from './theme';
import { clockLabel, DAY_NAMES, MONTH_NAMES } from './time';
import type { Id, Page, PageElement, TextElement } from './types';

/**
 * A day of the planner on paper. The app writes the plan on it, and people write around it.
 *
 * Pages and elements have ids that follow from what they are. Two devices without a connection start the same page,
 * and an element is only written again when the plan itself is different.
 */

export const DAY_PAPER = 'daily';
const MARK = 'plan-';

export const dayPageId = (day: Day): Id => `day-${day}`;
export function dayOfPage(pageId: Id): Day | null {
  const day = pageId.startsWith('day-') ? pageId.slice(4) : '';
  return isDay(day) ? day : null;
}

const shortDate = (day: Day): string => `${DAY_NAMES[weekdayOf(day)]}, ${MONTH_NAMES[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8))}`;

export function dayPage(day: Day, now: number): Page {
  return { id: dayPageId(day), title: `${shortDate(day)}, ${day.slice(0, 4)}`, template: DAY_PAPER, order: dayNumber(day), createdAt: now, updatedAt: now };
}

/** Short and the same everywhere. It only has to tell apart what is on one page. */
function fingerprint(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** As much of the text as fits on one line. */
export function cutText(text: string, width: number, font: TextElement['font'], size: number, weight: TextElement['weight'] = 400): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (measure(line, font, size, weight) <= width) return line;
  const letters = [...line];
  let n = letters.length;
  while (n > 0 && measure(`${letters.slice(0, n).join('')}…`, font, size, weight) > width) n--;
  return `${letters.slice(0, n).join('').trimEnd()}…`;
}

// Where the lines of the "Daily plan" paper are.
const HOURS = { x: 172, w: 434, first: 7, top: 252, step: 78, min: 226, max: 1470 };
const TOP_THREE = { x: 708, w: 380, y: 264, box: { x: 668, y: 246 } };
const TODO = { x: 692, w: 406, y: 536, step: 54, rows: 9, box: { x: 650, y: 516 } };
const DATE = { x: 946, y: 122, w: 154 };
const LINE = 36;

/** What the plan of a day looks like in handwriting. */
export function dayPaper(plan: DayPlan, day: Day): PageElement[] {
  const out: PageElement[] = [];
  const pageId = dayPageId(day);
  const put = (el: PageElement extends infer E ? (E extends PageElement ? Omit<E, 'id' | 'pageId' | 'z' | 'updatedAt'> : never) : never, about = '') => {
    // Twice the same thing on a day still needs two ids.
    out.push({ ...el, id: `${MARK}${fingerprint(`${about}|${JSON.stringify(el)}`)}`, pageId, z: out.length + 1, updatedAt: 0 } as PageElement);
  };
  /** Writes on a line, and says where the words end. `y` is where the letters stand. */
  const write = (text: string, x: number, y: number, w: number, about: string, style: Partial<TextElement> = {}): number => {
    const { size = 28, weight = 400 } = style;
    const words = cutText(text, w, 'hand', size, weight);
    if (!words) return x;
    const el = fitText({ id: '', pageId: '', z: 0, updatedAt: 0, type: 'text', text: words, font: 'hand', size, weight, color: colors.ink, x, y: 0, w: w + 6, h: 0, auto: true, ...style }, w + 6);
    const { id: _id, pageId: _page, z: _z, updatedAt: _at, ...seed } = el;
    put({ ...seed, y: Math.round(y - size * 1.06) }, about);
    return x + el.w;
  };
  const tick = (x: number, y: number, about: string) => put({ type: 'path', x: x + 3, y: y - 1, w: 24, h: 21, vw: 24, vh: 21, d: 'M0 11C3 14 6 17 8 21C12 13 17 6 24 0', stroke: colors.primary, width: 3.4 }, `${about}|tick`);

  write(shortDate(day), DATE.x, DATE.y, DATE.w, 'date', { size: 27 });

  let free = 0;
  for (const { item, done } of plan.timed) {
    const at = HOURS.top + (item.minute! / 60 - HOURS.first) * HOURS.step - 7;
    const y = Math.round(Math.min(HOURS.max, Math.max(HOURS.min, at, free)));
    // The hours stand at the edge of the paper. Everything else says when it is.
    const exact = item.minute! % 60 === 0 && y === Math.round(at);
    const when = clockLabel(item.minute!).replace(/ [AP]M$/, '');
    const after = write(exact ? item.title : `${when} ${item.title}`, HOURS.x, y, HOURS.w - (done ? 34 : 0), item.id, done ? { color: colors.muted } : {});
    if (done) tick(after + 4, y - 20, item.id);
    const end = Math.round(Math.min(HOURS.max, HOURS.top + ((item.minute! + (item.length ?? 0)) / 60 - HOURS.first) * HOURS.step - 32));
    if (end > y + 6) put({ type: 'shape', shape: 'line', x: 163, y: y - 22, w: 0, h: end - y + 22, color: item.frog ? '#ec9465' : '#9cc3a4', width: 4 }, item.id);
    free = y + LINE;
  }

  if (plan.frog) {
    write(plan.frog.item.title, TOP_THREE.x, TOP_THREE.y, TOP_THREE.w, plan.frog.item.id, { weight: 700, size: 29 });
    if (plan.frog.done) tick(TOP_THREE.box.x, TOP_THREE.box.y, plan.frog.item.id);
  }

  const rows: (PlanEntry | number)[] = plan.todos.length > TODO.rows ? [...plan.todos.slice(0, TODO.rows - 1), plan.todos.length - TODO.rows + 1] : plan.todos;
  rows.forEach((row, i) => {
    const y = TODO.y + i * TODO.step;
    if (typeof row === 'number') {
      write(`and ${row} more in the planner`, TODO.x, y, TODO.w, 'more', { color: colors.muted });
      return;
    }
    write(row.item.title, TODO.x, y, TODO.w, row.item.id, row.done ? { color: colors.muted } : {});
    if (row.done) tick(TODO.box.x, TODO.box.y + i * TODO.step, row.item.id);
  });
  return out;
}

/** What has to be written and what has to go so that a page shows the plan. Null when it does already. */
export function updatePaper(plan: DayPlan, day: Day, there: PageElement[]): { elements: PageElement[]; remove: PageElement[] } | null {
  const wanted = dayPaper(plan, day);
  const ids = new Set(wanted.map((el) => el.id));
  const known = new Set(there.map((el) => el.id));
  const elements = wanted.filter((el) => !known.has(el.id));
  const remove = there.filter((el) => el.id.startsWith(MARK) && !ids.has(el.id));
  if (!elements.length && !remove.length) return null;
  // Under everything somebody wrote or drew.
  const lowest = Math.min(1, ...there.map((el) => el.z)) - elements.length;
  return { elements: elements.map((el, i) => ({ ...el, z: lowest + i })), remove };
}
