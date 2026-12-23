import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  acceptDraft,
  addDays,
  addMonths,
  changeItem,
  type Day,
  dayLabel,
  dayOfPage,
  dayPage,
  dayPaper,
  fallsOn,
  formerFrogs,
  isDay,
  isDone,
  isId,
  leftOver,
  longDay,
  mergeItems,
  monthDays,
  newPlanItem,
  nextDay,
  nextReminders,
  PAGE_H,
  PAGE_W,
  type PageElement,
  planBetween,
  type PlanItem,
  planOn,
  planRepeatLabel,
  planWhen,
  type PlanWords,
  progress,
  readPlan,
  readTime,
  reminderLabel,
  restoreItem,
  someday,
  spanLabel,
  tickItem,
  timeBoxes,
  updatePaper,
  weekDays,
  weekLabel,
} from '../src/index';

/** A Wednesday, a quarter past ten. */
const today = '2026-12-23';
const now = { today, minute: 10 * 60 + 15 };
const NOW = new Date(2026, 11, 23, 10, 15).getTime();

let count = 0;
function item(title: string, words: Partial<PlanWords> = {}, date: Day | null = today): PlanItem {
  count++;
  return newPlanItem({ title, ...words }, { id: `item-${count}`, date, order: count, now: NOW });
}
const every = (unit: 'day' | 'week' | 'month' | 'year', days: number[] = [], gap = 1, until: Day | null = null) => ({ every: unit, gap, days, until });
/** The days on which something falls between two days. */
const days = (i: PlanItem, from: Day, to: Day) => [...planBetween([i], from, to).keys()];

describe('days', () => {
  it('knows which days exist', () => {
    assert.ok(isDay('2028-02-29'));
    for (const wrong of ['2027-02-29', '2026-13-01', '2026-1-1', 'today', '', null, 20261223]) assert.ok(!isDay(wrong), String(wrong));
  });
  it('names a day the way people do', () => {
    assert.deepEqual([dayLabel(today, today), dayLabel('2026-12-24', today), dayLabel('2026-12-22', today), dayLabel('2026-12-28', today), dayLabel('2027-01-04', today)], ['Today', 'Tomorrow', 'Yesterday', 'Mon, Dec 28', 'Mon, Jan 4, 2027']);
    assert.equal(longDay(today, today), 'Wednesday, December 23');
  });
  it('starts weeks on the day somebody is used to', () => {
    assert.deepEqual([weekDays(today, 1)[0], weekDays(today, 1)[6]], ['2026-12-21', '2026-12-27']);
    assert.deepEqual([weekDays(today, 0)[0], weekDays(today, 0)[6]], ['2026-12-20', '2026-12-26']);
    assert.equal(weekLabel(today, 1, today), 'December 21 – 27');
    assert.equal(weekLabel('2027-01-01', 1, today), 'Dec 28 – Jan 3');
    assert.equal(weekLabel('2027-01-05', 1, today), 'January 4 – 10, 2027');
  });
  it('shows whole weeks for a month', () => {
    const december = monthDays(today, 1);
    assert.deepEqual([december.length, december[0], december.at(-1)], [35, '2026-11-30', '2027-01-03']);
    // February 2027 starts on a Monday and has 28 days.
    assert.equal(monthDays('2027-02-10', 1).length, 28);
  });
  it('keeps to the last day of short months', () => {
    assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
    assert.equal(addMonths('2026-12-31', 14), '2028-02-29');
    assert.equal(addMonths('2027-01-15', -1), '2026-12-15');
  });
});

describe('things that repeat', () => {
  it('fall on their weekdays until they end, without the days that were left out', () => {
    const class_ = { ...item('Biology', { repeat: every('week', [1, 3], 1, '2027-01-13') }), skip: ['2026-12-28'] };
    assert.deepEqual(days(class_, today, '2027-02-01'), ['2026-12-23', '2026-12-30', '2027-01-04', '2027-01-06', '2027-01-11', '2027-01-13']);
  });
  it('come every other week, also over New Year', () => {
    const trash = item('Trash', { repeat: every('week', [2], 2) });
    assert.equal(trash.date, '2027-01-05', 'starts on a day it falls on');
    assert.deepEqual(days(trash, today, '2027-02-10'), ['2027-01-05', '2027-01-19', '2027-02-02']);
  });
  it('use the last day of a short month and find leap days', () => {
    const rent = item('Rent', { repeat: every('month') }, '2027-01-31');
    assert.deepEqual(days(rent, '2027-01-01', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    const birthday = item('Birthday', { repeat: every('year') }, '2024-02-29');
    assert.equal(nextDay(birthday, today), '2027-02-28');
    assert.ok(fallsOn(birthday, '2028-02-29') && !fallsOn(birthday, '2028-02-28'));
  });
  it('are described in words', () => {
    const label = (r: ReturnType<typeof every>) => planRepeatLabel(r, today, today);
    assert.equal(label(every('day')), 'Every day');
    assert.equal(label(every('week', [5, 4, 3, 2, 1])), 'Every weekday');
    assert.equal(label(every('week', [0, 1, 3])), 'Every Mon, Wed and Sun');
    assert.equal(label(every('week', [3], 2, '2027-05-08')), 'Every 2 weeks on Wednesday until May 8, 2027');
    assert.equal(label(every('month')), 'Every month on the 23rd');
    assert.equal(label(every('year')), 'Every year on Dec 23');
  });
});

describe('ticking off', () => {
  it('counts for one day of something that repeats', () => {
    const run = tickItem(item('Run', { repeat: every('day') }), today, true, NOW);
    assert.deepEqual([isDone(run, today), isDone(run, '2026-12-24')], [true, false]);
    assert.equal(isDone(tickItem(run, today, false, NOW), today), false, 'and can be taken back in the same moment');
  });
  it('keeps the words of one device and the ticks of the other', () => {
    const start = item('Essay');
    const renamed = changeItem(start, { title: 'History essay' }, NOW + 5000);
    const ticked = tickItem(start, today, true, NOW + 1000);
    for (const both of [mergeItems(renamed, ticked), mergeItems(ticked, renamed)]) {
      assert.equal(both.title, 'History essay');
      assert.ok(isDone(both, today));
    }
  });
  it('keeps days that two devices ticked off without a connection', () => {
    const habit = item('Read', { repeat: every('day') });
    const both = mergeItems(tickItem(habit, '2026-12-23', true, NOW), tickItem(habit, '2026-12-24', true, NOW + 1));
    assert.deepEqual([isDone(both, '2026-12-23'), isDone(both, '2026-12-24')], [true, true]);
  });
  it('is not lost when something starts or stops repeating', () => {
    const done = tickItem(item('Water the plants'), today, true, NOW);
    const weekly = changeItem(done, { repeat: every('week', [3]) }, NOW + 1);
    assert.deepEqual([isDone(weekly, today), isDone(weekly, '2026-12-30')], [true, false]);
    assert.ok(isDone(changeItem(weekly, { repeat: null }, NOW + 2), today));
  });
});

describe('taking something back', () => {
  it('brings back the words and the ticks, also after somebody deleted it', () => {
    const before = tickItem(item('Read', { repeat: every('day') }), today, true, NOW);
    const after = tickItem(tickItem(changeItem(before, { title: 'Write' }, NOW + 5), today, false, NOW + 6), addDays(today, 1), true, NOW + 7);
    const back = restoreItem(before, after, NOW + 9);
    assert.equal(back.title, 'Read');
    assert.deepEqual([isDone(back, today), isDone(back, addDays(today, 1))], [true, false]);
    // Another device that has seen the change takes it back too.
    assert.deepEqual(mergeItems(after, back), back);
    const again = restoreItem(before, undefined, NOW + 20);
    assert.ok(isDone(again, today) && again.updatedAt === NOW + 20);
  });
});

describe('reminders', () => {
  const at = (day: Day, h: number, m = 0) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8)), h, m).getTime();
  it('come before things start, the next one first', () => {
    const list = [
      item('Swimming', { minute: 17 * 60 + 30, repeat: every('week', [3, 5]) }),
      item('Dentist', { minute: 15 * 60 }),
      item('Trip', { minute: 0, date: '2026-12-26' }),
      item('Too late', { minute: 10 * 60 + 20 }),
      item('No time'),
      { ...item('Quiet', { minute: 900 }), remind: null },
    ].map((i) => (i.minute === null || i.title === 'Quiet' ? i : { ...i, remind: i.title === 'Trip' ? 1440 : 10 }));
    const next = nextReminders(list, NOW, 7, 10);
    assert.deepEqual(
      next.map((r) => [r.item.title, r.day, r.at]),
      [
        ['Dentist', '2026-12-23', at('2026-12-23', 14, 50)],
        ['Swimming', '2026-12-23', at('2026-12-23', 17, 20)],
        ['Trip', '2026-12-26', at('2026-12-25', 0)],
        ['Swimming', '2026-12-25', at('2026-12-25', 17, 20)],
        ['Swimming', '2026-12-30', at('2026-12-30', 17, 20)],
      ],
    );
    assert.deepEqual(next.slice(0, 3).map(reminderLabel), ['Today at 3:00 PM', 'Today at 5:30 PM', 'Tomorrow at 12:00 AM']);
    assert.equal(nextReminders(list, NOW, 7, 2).length, 2);
  });

  it('are not needed for what is done', () => {
    const swim = { ...item('Swimming', { minute: 1050, check: true, repeat: every('day') }), remind: 0 };
    const done = tickItem(swim, today, true, NOW);
    assert.equal(nextReminders([done], NOW, 1, 9)[0]!.day, addDays(today, 1));
  });
});

describe('a day', () => {
  it('has a frog, a schedule by time and a list', () => {
    const items = [item('Lunch', { minute: 720 }), item('Buy milk'), item('Lab report', { frog: true }), item('Class', { minute: 540, length: 75 }), item('Tomorrow', {}, '2026-12-24')];
    const day = planOn(items, today);
    assert.equal(day.frog?.item.title, 'Lab report');
    assert.deepEqual(day.timed.map((e) => e.item.title), ['Class', 'Lunch']);
    assert.deepEqual(day.todos.map((e) => e.item.title), ['Buy milk']);
    // Appointments are not something to tick off.
    assert.deepEqual(progress(day), { done: 0, all: 2 });
  });
  it('has only one frog, also when two devices chose one', () => {
    const habit = item('Practice piano', { frog: true, repeat: every('day') });
    const first = item('Call the bank', { frog: true });
    const second = { ...item('Lab report', { frog: true }), updatedAt: NOW + 10 };
    const day = planOn([habit, first, second], today);
    assert.equal(day.frog?.item.title, 'Lab report');
    assert.deepEqual(day.todos.map((e) => e.item.title), ['Practice piano', 'Call the bank']);
    assert.deepEqual(formerFrogs([habit, first, second], second, NOW + 20).map((i) => [i.title, i.frog]), [['Call the bank', false]]);
  });
  it('gets asked about what was left from before, but not about appointments or things that come back', () => {
    const items = [item('Essay', {}, '2026-12-21'), item('Dentist', { minute: 900 }, '2026-12-21'), item('Run', { repeat: every('day') }, '2026-12-01'), tickItem(item('Done', {}, '2026-12-22'), '2026-12-22', true, NOW), item('Work on slides', { minute: 900, check: true }, '2026-12-20')];
    assert.deepEqual(leftOver(items, today).map((e) => e.item.title), ['Work on slides', 'Essay']);
  });
  it('shows things that overlap side by side', () => {
    const at = (minute: number, length?: number) => item(`At ${minute}`, { minute, length });
    const boxes = timeBoxes(planOn([at(540, 120), at(600, 60), at(630, 60), at(660, 60), at(800)], today).timed);
    assert.deepEqual(boxes.map((b) => [b.from, b.column, b.columns]), [[540, 0, 3], [600, 1, 3], [630, 2, 3], [660, 0, 3], [800, 0, 1]]);
  });
  it('writes times without repeating AM and PM', () => {
    assert.deepEqual([spanLabel(900, null), spanLabel(900, 90), spanLabel(660, 120), spanLabel(1410, 60)], ['3:00 PM', '3:00 – 4:30 PM', '11:00 AM – 1:00 PM', '11:30 PM – 12:30 AM']);
    assert.equal(planWhen(item('Yoga', { minute: 480, repeat: every('week', [1, 2, 3, 4, 5]) }), today), 'Every weekday, 8:00 AM');
    assert.equal(planWhen(item('Learn to sail', {}, null), today), 'Someday');
  });
});

describe('what Pip suggests', () => {
  const blank = { id: null, note: '', date: null, minute: null, length: null, repeat: null, check: true, frog: false };
  it('adds new things and moves those that exist, without losing what they carried', () => {
    const essay = { ...item('Essay'), note: 'Two pages', notebookId: 'notebook1', pageId: 'page01' };
    const accepted = acceptDraft(
      { title: 'Today', items: [{ ...blank, id: essay.id, title: 'Essay', date: '2026-12-24', minute: 600, length: 90 }, { ...blank, title: 'Read chapter 4', date: today, frog: true }] },
      { find: (id) => (id === essay.id ? essay : undefined), order: 50, now: NOW + 1, remind: 10, newId: () => 'fresh1' },
    );
    assert.deepEqual([accepted[0]!.id, accepted[0]!.date, accepted[0]!.minute, accepted[0]!.note, accepted[0]!.pageId, accepted[0]!.check, accepted[0]!.remind], [essay.id, '2026-12-24', 600, 'Two pages', 'page01', true, 10]);
    assert.deepEqual([accepted[1]!.id, accepted[1]!.frog, accepted[1]!.remind], ['fresh1', true, null]);
  });
  it('leaves something that repeats alone', () => {
    const habit = item('Run', { repeat: every('day') });
    const [added] = acceptDraft({ title: 'x', items: [{ ...blank, id: habit.id, title: 'Run', date: '2026-12-24' }] }, { find: () => habit, order: 1, now: NOW, remind: null, newId: () => 'fresh2' });
    assert.deepEqual([added!.id, added!.repeat], ['fresh2', null]);
  });
  it('knows what somebody would do someday', () => {
    assert.deepEqual(someday([item('Sail', {}, null), item('Today')]).map((e) => e.item.title), ['Sail']);
  });
});

describe('a day on paper', () => {
  const items = () => [item('Lab report', { frog: true }), item('Early run', { minute: 330 }), item('Biology', { minute: 570, length: 75 }), item('Chemistry', { minute: 575 }), item('Late movie', { minute: 1430 }), ...Array.from({ length: 12 }, (_, i) => item(`Buy thing number ${i} for the long weekend at the lake`))];
  it('writes everything inside the sheet and nothing over each other', () => {
    const written = dayPaper(planOn(items(), today), today);
    for (const el of written) {
      assert.ok(el.x >= 0 && el.y >= 0 && el.x + el.w <= PAGE_W && el.y + el.h <= PAGE_H, `${JSON.stringify(el)} is on the page`);
      assert.ok(isId(el.id));
    }
    const words = written.filter((el) => el.type === 'text');
    assert.equal(words.length, 1 + 4 + 1 + 9, 'the date, the schedule, the frog and nine lines of things to do');
    for (const [i, a] of words.entries()) for (const b of words.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || Math.abs(a.y - b.y) >= 30, `${a.text} / ${b.text}`);
    assert.ok(words.some((el) => el.text === 'and 4 more in the planner'));
  });
  it('is the same on two devices, and stays as it is while the plan does', () => {
    const plan = planOn(items(), today);
    const page = dayPaper(plan, today);
    assert.deepEqual(dayPaper(plan, today), page);
    assert.equal(updatePaper(plan, today, page), null);
    assert.equal(dayOfPage(dayPage(today, NOW).id), today);
    assert.equal(dayOfPage('day-2026-02-30'), null);
  });
  it('follows the plan and leaves what somebody wrote alone', () => {
    const milk = item('Buy milk');
    const run = item('Run');
    const page = dayPaper(planOn([milk, run], today), today);
    const note = { ...page[0]!, id: 'my-own-note', z: 9 } as PageElement;
    const next = updatePaper(planOn([tickItem(milk, today, true, NOW)], today), today, [...page, note])!;
    assert.deepEqual(next.remove.map((el) => (el.type === 'text' ? el.text : el.type)), ['Buy milk', 'Run']);
    assert.deepEqual(next.elements.map((el) => el.type), ['text', 'path'], 'the same words in gray, with a tick');
    assert.ok(next.elements.every((el) => el.z < note.z));
  });
  it('is not written again just because somebody moved a line', () => {
    const plan = planOn([item('Buy milk')], today);
    const moved = dayPaper(plan, today).map((el) => ({ ...el, x: el.x + 40 }));
    assert.equal(updatePaper(plan, today, moved), null);
  });
});

describe('quick add', () => {
  const read = (text: string, at = now) => readPlan(text, at);
  const cases: [string, PlanWords][] = [
    // Nothing to understand
    ['Buy milk', { title: 'Buy milk' }],
    ['  Buy   milk ', { title: 'Buy milk' }],
    ['Read pages 3-5', { title: 'Read pages 3-5' }],
    ['Read chapter 3/4', { title: 'Read chapter 3/4' }],
    ['Cook for 4', { title: 'Cook for 4' }],
    ['Buy sun cream', { title: 'Buy sun cream' }],
    ['Lie in the sun', { title: 'Lie in the sun' }],
    ['Weekly report', { title: 'Weekly report' }],
    ['Write the 2nd draft', { title: 'Write the 2nd draft' }],
    ['Meet at 5 Main Street', { title: 'Meet at 5 Main Street' }],
    ['Morning pages', { title: 'Morning pages' }],
    ['March for our lives', { title: 'March for our lives' }],
    ['Call 555 1234', { title: 'Call 555 1234' }],
    ['Tomorrow', { title: 'Tomorrow' }],
    ['Take medicine at 8am and 8pm', { title: 'Take medicine at 8am and 8pm' }],
    ['Check mail at 9 and 5', { title: 'Check mail at 9 and 5' }],
    ['Visit Berlin May 3-7', { title: 'Visit Berlin May 3-7' }],
    // Days
    ['Buy milk tomorrow', { title: 'Buy milk', date: '2026-12-24' }],
    ['tomorrow buy milk', { title: 'buy milk', date: '2026-12-24' }],
    ['Call mom tomorrow!', { title: 'Call mom!', date: '2026-12-24' }],
    ['Essay due Friday', { title: 'Essay', date: '2026-12-25' }],
    ['Plan the party on wednesday', { title: 'Plan the party', date: '2026-12-30' }],
    ['Call Ana this wednesday', { title: 'Call Ana', date: '2026-12-23' }],
    ['Essay next friday', { title: 'Essay', date: '2027-01-01' }],
    ['Gym sat', { title: 'Gym', date: '2026-12-26' }],
    ['Gym sat 6pm', { title: 'Gym', date: '2026-12-26', minute: 1080 }],
    ['Pick up the suit by thu', { title: 'Pick up the suit', date: '2026-12-24' }],
    ['Exam Jan 14', { title: 'Exam', date: '2027-01-14' }],
    ['Exam on January 14th, 2028', { title: 'Exam', date: '2028-01-14' }],
    ['14 January exam', { title: 'exam', date: '2027-01-14' }],
    ['Exam on 1/14', { title: 'Exam', date: '2027-01-14' }],
    ['Exam 14/1/2027', { title: 'Exam', date: '2027-01-14' }],
    ['Exam 14.1.', { title: 'Exam', date: '2027-01-14' }],
    ['Exam 2027-01-14', { title: 'Exam', date: '2027-01-14' }],
    ['Pay rent on the 1st', { title: 'Pay rent', date: '2027-01-01' }],
    ['Check on Leo in 3 days', { title: 'Check on Leo', date: '2026-12-26' }],
    ['Check on Leo in two weeks', { title: 'Check on Leo', date: '2027-01-06' }],
    ['Clean the garage next week', { title: 'Clean the garage', date: '2026-12-28' }],
    ['Clean the garage this weekend', { title: 'Clean the garage', date: '2026-12-26' }],
    ['Learn to sail someday', { title: 'Learn to sail', date: null }],
    // Times
    ['Dentist tomorrow 3pm', { title: 'Dentist', date: '2026-12-24', minute: 900 }],
    ['Dentist tomorrow at 3 for 1h', { title: 'Dentist', date: '2026-12-24', minute: 900, length: 60 }],
    ['Dentist at 9', { title: 'Dentist', minute: 540 }],
    ['Dentist at 15:30', { title: 'Dentist', minute: 930 }],
    ['Dentist 3:30 p.m.', { title: 'Dentist', minute: 930 }],
    ['Meet Sam at 8.30', { title: 'Meet Sam', minute: 510 }],
    ['Meet Sam tomorrow 8.30', { title: 'Meet Sam', date: '2026-12-24', minute: 510 }],
    ['Meet at 8.', { title: 'Meet.', minute: 480 }],
    ['Sell at 2.5', { title: 'Sell at 2.5' }],
    ['Class 8.30-10.15', { title: 'Class', minute: 510, length: 105 }],
    ['Lunch with Ana at noon', { title: 'Lunch with Ana', minute: 720 }],
    ['Lunch at 1 with Ana', { title: 'Lunch with Ana', minute: 780 }],
    ['Flight 06:45', { title: 'Flight', minute: 405 }],
    ['Class 9:30-10:45', { title: 'Class', minute: 570, length: 75 }],
    ['Class from 9 to 11', { title: 'Class', minute: 540, length: 120 }],
    ['Class 11-1pm', { title: 'Class', minute: 660, length: 120 }],
    ['Class 3-4pm', { title: 'Class', minute: 900, length: 60 }],
    ['Night shift 10pm to 6am', { title: 'Night shift', minute: 1320, length: 480 }],
    ['Run tomorrow morning', { title: 'Run', date: '2026-12-24', minute: 540 }],
    ['Run tomorrow morning at 6', { title: 'Run', date: '2026-12-24', minute: 360 }],
    ['Dinner tonight at 8', { title: 'Dinner', date: today, minute: 1200 }],
    ['Dinner friday evening', { title: 'Dinner', date: '2026-12-25', minute: 1140 }],
    ['Take the cake out in 20 minutes', { title: 'Take the cake out', date: today, minute: 635 }],
    ['Study for 45 min', { title: 'Study', length: 45 }],
    ['Study for an hour and a half', { title: 'Study', length: 90 }],
    ['Study 1h30', { title: 'Study', length: 90 }],
    ['Call Dr. Lee (tomorrow at 4)', { title: 'Call Dr. Lee', date: '2026-12-24', minute: 960 }],
    ['1:1 with Sam tomorrow 10', { title: '1:1 with Sam', date: '2026-12-24', minute: 600 }],
    ['Dinner with Ana 7:30', { title: 'Dinner with Ana', minute: 1170 }],
    ['Breakfast at 6', { title: 'Breakfast', minute: 360 }],
    ['Party 8pm-1am', { title: 'Party', minute: 1200, length: 300 }],
    ['Finish the lab report 🐸', { title: 'Finish the lab report', frog: true }],
    // Again and again
    ['Water the plants every day', { title: 'Water the plants', date: today, repeat: every('day') }],
    ['Stand-up every weekday 9:45', { title: 'Stand-up', date: '2026-12-24', minute: 585, repeat: every('week', [1, 2, 3, 4, 5]) }],
    ['Gym every Mon and Wed at 7pm', { title: 'Gym', date: today, minute: 1140, repeat: every('week', [1, 3]) }],
    ['Biology every mon, wed, fri 10am-11:15am until May 7', { title: 'Biology', date: '2026-12-25', minute: 600, length: 75, repeat: every('week', [1, 3, 5], 1, '2027-05-07') }],
    ['Piano on Tuesdays 4pm', { title: 'Piano', date: '2026-12-29', minute: 960, repeat: every('week', [2]) }],
    ['Trash every other thursday', { title: 'Trash', date: '2026-12-24', repeat: every('week', [4], 2) }],
    ['Backup every 2 weeks', { title: 'Backup', date: today, repeat: every('week', [3], 2) }],
    ['Vitamins every morning', { title: 'Vitamins', date: '2026-12-24', minute: 540, repeat: every('day') }],
    ['Rent every month on the 1st', { title: 'Rent', date: '2027-01-01', repeat: every('month') }],
    ['Rent on the 1st of every month', { title: 'Rent', date: '2027-01-01', repeat: every('month') }],
    ['Pay bills every 15th', { title: 'Pay bills', date: '2027-01-15', repeat: every('month') }],
    ['Gym mon/wed/fri 7am', { title: 'Gym', date: '2026-12-25', minute: 420, repeat: every('week', [1, 3, 5]) }],
    ['Stand-up daily 9:45', { title: 'Stand-up', date: '2026-12-24', minute: 585, repeat: every('day') }],
    ['Call grandma weekly', { title: 'Call grandma', date: today, repeat: every('week', [3]) }],
    ['Mom’s birthday every year on March 3', { title: 'Mom’s birthday', date: '2027-03-03', repeat: every('year') }],
  ];
  for (const [text, expected] of cases) it(`reads “${text.trim()}”`, () => assert.deepEqual(read(text), expected));

  it('knows every way to write a time in a field for one', () => {
    const times: [string, number | undefined][] = [['8:30', 510], ['8.30', 510], ['830', 510], ['0830', 510], ['8h30', 510], ['8h', 480], ['8', 480], ['8am', 480], ['8:30 pm', 1230], ['830pm', 1230], ['3', 900], ['15:45', 945], ['1545', 945], ['noon', 720], ['', undefined], ['99', undefined], ['1299', undefined], ['8 apples', undefined], ['later', undefined]];
    for (const [text, minute] of times) assert.equal(readTime(text), minute, text);
  });
  it('starts something that repeats on the day somebody is looking at', () => {
    assert.equal(read('Pack lunch every day', { ...now, day: '2026-12-30' } as typeof now).date, '2026-12-30');
  });
  it('makes appointments of things with a time, and things to tick off of all others', () => {
    const make = (text: string) => newPlanItem(readPlan(text, now), { id: 'aaaaaa', date: today, order: 1, now: NOW, remind: 10 });
    assert.deepEqual([make('Dentist 3pm').check, make('Dentist 3pm').remind], [false, 10]);
    assert.deepEqual([make('Buy milk').check, make('Buy milk').remind], [true, null]);
    assert.equal(make('Essay 3pm 🐸').check, true);
    assert.deepEqual([make('Sail 3pm someday').date, make('Sail 3pm someday').minute], [null, null]);
  });
});
