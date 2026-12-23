import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { addDays, changeItem, dayOf, isDone, newId, newPlanItem, planOn, tickItem, weekdayOf, type PlanItem, type PlanWords } from '@frog/core';
import { boot, type Harness } from '../../server/test/helpers';
import type { Remote } from '../src/data/api';
import { PlanBook } from '../src/data/planBook';
import { acceptPlan, addToPlan, changePlan, closePlanners, forgetPlanner, homeBook, moveItems, openPlanner, plannerUnsent, removePlan, savePlan, skipDay, syncPlanner, tick, usePlanner, type PlanForm } from '../src/data/planner';
import * as kv from './fakes/kv';
import { sendTo } from './fakes/session';

let h: Harness;
let offline = false;
let onSend: (() => void) | null = null;
const online = globalThis.fetch;
before(async () => {
  kv.use('phone');
  h = await boot({ SIGNUPS: 'open' });
  globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
    onSend?.();
    return offline ? Promise.reject(new TypeError('Failed to fetch')) : online(...args);
  }) as typeof fetch;
});

const opened: PlanBook[] = [];
afterEach(async () => {
  await closePlanners();
  await Promise.all(opened.splice(0).map((b) => b.close()));
});
after(async () => {
  globalThis.fetch = online;
  await h.close();
});

let people = 0;
let me: Remote;
const today = dayOf();
beforeEach(async () => {
  offline = false;
  me = { base: h.url, token: await h.signIn(`planner${people++}@example.com`) };
});

let last = 0;
const thing = (title: string, words: Partial<PlanWords> = {}): PlanItem => newPlanItem({ title, ...words }, { id: newId(), date: today, order: ++last, now: Date.now() });

/** The planner on a device that may have been used before. */
async function start(name: string): Promise<PlanBook> {
  const book = new PlanBook(name, me);
  opened.push(book);
  await book.open();
  return book;
}
/** Another device of the same person. */
async function device(name = `plan/${newId()}/`): Promise<PlanBook> {
  const book = await start(name);
  await book.sync();
  return book;
}
const titles = (book: PlanBook) => [...book.items.values()].map((i) => i.title).sort();
const find = (items: ReadonlyMap<string, PlanItem>, title: string) => [...items.values()].find((i) => i.title === title)!;

describe('a planner on two devices', () => {
  it('shows on one what was planned, changed and deleted on the other', async () => {
    const phone = await device();
    const laptop = await device();
    const essay = thing('Essay');
    phone.put([essay, thing('Laundry')]);
    assert.equal(phone.saving, 'saving');
    await phone.sync();
    assert.equal(phone.saving, 'saved');
    await laptop.sync();
    assert.deepEqual(titles(laptop), ['Essay', 'Laundry']);
    laptop.put([changeItem(laptop.items.get(essay.id)!, { title: 'Essay draft' }, Date.now())], [find(laptop.items, 'Laundry').id]);
    await laptop.sync();
    await phone.sync();
    assert.deepEqual(titles(phone), ['Essay draft']);
  });

  it('does not draw again what only came back from the server', async () => {
    const phone = await device();
    phone.put([thing('Essay')]);
    const { items } = phone;
    await phone.sync();
    await phone.sync();
    assert.equal(phone.items, items);
  });

  it('counts a tick here and new words from elsewhere', async () => {
    const phone = await device();
    const essay = thing('Essay');
    phone.put([essay]);
    await phone.sync();
    const laptop = await device();
    phone.put([tickItem(essay, today, true, Date.now())]);
    laptop.put([changeItem(essay, { title: 'Essay draft' }, Date.now() + 1)]);
    await laptop.sync();
    await phone.sync();
    await laptop.sync();
    for (const book of [phone, laptop]) {
      assert.deepEqual(titles(book), ['Essay draft']);
      assert.equal(isDone(book.items.get(essay.id)!, today), true);
    }
  });

  it('keeps a change that was made while the last one was being sent', async () => {
    const phone = await device();
    const essay = thing('One');
    phone.put([essay]);
    onSend = () => {
      onSend = null;
      phone.put([changeItem(essay, { title: 'Two' }, Date.now())]);
    };
    await phone.sync();
    assert.deepEqual([titles(phone), phone.unsent], [['Two'], true]);
    await phone.sync();
    assert.deepEqual(titles(await device()), ['Two']);
  });

  it('sends a whole year, and leaves out what the server refuses', async () => {
    const phone = await device();
    const year = Array.from({ length: 900 }, (_, i) => thing(`n${i}`, { date: addDays(today, i % 365) }));
    phone.put([...year, { ...thing('Broken'), date: 'not a day' }]);
    const warn = console.warn;
    console.warn = () => {};
    await phone.sync();
    console.warn = warn;
    assert.equal(phone.unsent, false);
    assert.equal((await device()).items.size, 900);
  });
});

describe('when the app goes away', () => {
  /** Waits for the network, but for no timer. */
  const answered = async (done: () => boolean | Promise<boolean>) => {
    const end = Date.now() + 5000;
    while (!(await done())) {
      if (Date.now() > end) assert.fail('nothing was sent');
      await new Promise((resolve) => setImmediate(resolve));
    }
  };

  it('sends the last change at once, because a phone stops all timers in the background', async (t) => {
    const phone = await device();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    phone.put([thing('Lock the door')]);
    phone.leave(false);
    await answered(() => !phone.unsent);
    t.mock.timers.reset();
    assert.deepEqual(titles(await device()), ['Lock the door']);
  });

  it('also sends what was planned while the last request was on its way', async (t) => {
    const phone = await device();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    phone.put([thing('Lock the door')]);
    onSend = () => {
      onSend = null;
      phone.put([thing('Water the plants')]);
      phone.leave(false);
    };
    void phone.sync();
    await answered(() => !phone.unsent);
    t.mock.timers.reset();
    assert.deepEqual(titles(await device()), ['Lock the door', 'Water the plants']);
  });

  it('sends the last change from a tab that is closed, and again the next time, because nobody heard the answer', async () => {
    const laptop = await device();
    const phone = await device();
    laptop.put([thing('Lock the door')]);
    laptop.leave(true);
    await laptop.close();
    await answered(async () => {
      await phone.sync();
      return phone.items.size > 0;
    });
    assert.deepEqual(titles(phone), ['Lock the door']);

    const again = await start(laptop.key);
    assert.equal(again.unsent, true);
    await again.sync();
    assert.deepEqual([titles(again), again.saving], [['Lock the door'], 'saved']);
  });
});

describe('without a connection', () => {
  it('keeps planning, survives a restart and catches up later', async () => {
    const phone = await device('plan/phone/');
    const old = thing('Old');
    phone.put([old]);
    await phone.sync();
    offline = true;
    phone.put([thing('On the train'), thing('Someday', { date: null })], [old.id]);
    await phone.sync();
    assert.equal(phone.saving, 'offline');
    await phone.close();

    const again = await start('plan/phone/');
    assert.deepEqual([titles(again), again.unsent], [['On the train', 'Someday'], true]);
    offline = false;
    await again.sync();
    assert.equal(again.saving, 'saved');
    assert.deepEqual(titles(await device()), ['On the train', 'Someday']);
  });

  it('sends the next change right away, however long the last tries have failed', async () => {
    const phone = await device();
    offline = true;
    phone.put([thing('On the train')]);
    for (let i = 0; i < 6; i++) await phone.sync();
    offline = false;
    phone.put([thing('At the station')]);
    for (let i = 0; i < 100 && phone.unsent; i++) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(phone.saving, 'saved');
  });

  it('stores a change again when the device could not the first time', async () => {
    const phone = await device('plan/full/');
    const warn = console.warn;
    console.warn = () => {};
    kv.refuse(1);
    phone.put([thing('Essay')]);
    await phone.writeDisk();
    console.warn = warn;
    phone.put([thing('Laundry', { date: null })]);
    await phone.close();
    assert.deepEqual(titles(await start('plan/full/')), ['Essay', 'Laundry']);
  });
});

describe('planning in the app', () => {
  const plans = () => usePlanner.getState().items;
  const plan = () => planOn(plans().values(), today);
  beforeEach(async () => {
    kv.use(newId());
    sendTo('cloud', me);
    await openPlanner('cloud');
    await syncPlanner('cloud');
  });

  it('adds something, and takes it back', () => {
    const undo = changePlan([thing('Essay')]);
    assert.equal(plan().todos[0]!.item.title, 'Essay');
    undo();
    assert.equal(plans().size, 0);
  });

  it('brings back what was deleted, also after the server knows', async () => {
    const item = addToPlan({ title: 'Swimming', minute: 1050 }, today);
    assert.deepEqual([item.check, item.remind], [false, 10]);
    tick(plan().timed[0]!, true);
    await syncPlanner('cloud');
    const undo = changePlan([], [item.id]);
    await syncPlanner('cloud');
    assert.equal(plans().size, 0);
    undo();
    await syncPlanner('cloud');
    assert.equal(plannerUnsent(), false);
    const other = await device();
    assert.deepEqual([titles(other), isDone(other.items.get(item.id)!, today)], [['Swimming'], true]);
  });

  it('has one frog a day, and undoing brings back the one before', () => {
    addToPlan({ title: 'Report', frog: true }, today);
    const undo = changePlan([thing('Taxes', { frog: true })]);
    assert.equal(plan().frog!.item.title, 'Taxes');
    assert.deepEqual(plan().todos.map((e) => e.item.title), ['Report']);
    undo();
    assert.equal(plan().frog!.item.title, 'Report');
  });

  it('moves what was left from yesterday to today', () => {
    const yesterday = addDays(today, -1);
    changePlan([thing('Old frog', { date: yesterday, frog: true }), thing('Call', { date: yesterday, minute: 1, check: true })]);
    const undo = moveItems([...plans().values()], today);
    assert.equal(plan().frog!.item.title, 'Old frog');
    // One minute after midnight has passed, so it can be done at any time.
    assert.deepEqual([find(plans(), 'Call').minute, plan().todos.length], [null, 1]);
    undo();
    assert.deepEqual([plan().frog, find(plans(), 'Call').minute], [null, 1]);
  });

  it('counts something from last week for the day it gets done', () => {
    const old = thing('Call grandma', { date: addDays(today, -6) });
    changePlan([old]);
    tick({ item: old, day: old.date, done: false }, true, today);
    assert.deepEqual(plan().todos.map((e) => [e.item.title, e.done]), [['Call grandma', true]]);
  });

  it('takes over what Pip suggests', () => {
    addToPlan({ title: 'Read chapter 4' }, today);
    const known = find(plans(), 'Read chapter 4');
    const words = { title: '', note: '', minute: null, length: null, repeat: null, check: true, frog: false };
    const undo = acceptPlan({
      title: 'Exam week',
      items: [
        { ...words, id: known.id, title: 'Read chapter 4', date: addDays(today, 1) },
        { ...words, id: null, title: 'Practice test', date: today, minute: 900, length: 60, frog: true },
      ],
    });
    assert.deepEqual([plan().frog!.item.title, plan().todos.length, find(plans(), 'Read chapter 4').date], ['Practice test', 0, addDays(today, 1)]);
    undo();
    assert.deepEqual([plans().size, plan().todos.length], [1, 1]);
  });

  describe('something that repeats', () => {
    const daily = { every: 'day', gap: 1, days: [], until: null } as const;
    const form = (title: string, more: Partial<PlanForm> = {}): PlanForm => ({ title, note: '', date: today, minute: null, length: null, repeat: { ...daily, days: [] }, check: true, frog: false, remind: null, notebookId: null, pageId: null, ...more });
    const on = (day: string) => planOn(plans().values(), day).todos.map((e) => `${e.item.title}${e.done ? ', done' : ''}`);
    const [yesterday, tomorrow] = [addDays(today, -1), addDays(today, 1)];

    it('can be different on one day, which keeps its tick', () => {
      const { item } = savePlan(form('Run', { date: yesterday }), null);
      tick({ item, day: today, done: false }, true, today);
      const { item: long, undo } = savePlan(form('Long run', { repeat: null }), plans().get(item.id)!, today);
      assert.notEqual(long.id, item.id);
      assert.deepEqual([on(yesterday), on(today), on(tomorrow)], [['Run'], ['Long run, done'], ['Run']]);
      undo();
      assert.deepEqual([plans().size, on(today)], [1, ['Run, done']]);
    });

    it('starts on the first day it falls on', () => {
      const friday = addDays(today, 3);
      const { item } = savePlan(form('Choir', { repeat: { every: 'week', gap: 1, days: [weekdayOf(friday)], until: null } }), null);
      assert.equal(item.date, friday);
      assert.deepEqual([on(today), on(friday), on(addDays(friday, 7))], [[], ['Choir'], ['Choir']]);
    });

    it('can leave out a day, end, or go completely', () => {
      const { item } = savePlan(form('Run', { date: yesterday }), null);
      const around = () => [on(yesterday), on(today), on(tomorrow)].map((list) => list.length).join();
      const back = [skipDay(item, today)];
      assert.equal(around(), '1,0,1');
      back.push(removePlan(plans().get(item.id)!, tomorrow));
      assert.equal(around(), '1,0,0');
      back.push(removePlan(plans().get(item.id)!));
      assert.equal(around(), '0,0,0');
      const seen = [];
      while (back.length) seen.push((back.pop()!(), around()));
      assert.deepEqual(seen, ['1,0,0', '1,0,1', '1,1,1']);
      // From its first day on, that is all of it.
      removePlan(plans().get(item.id)!, yesterday);
      assert.equal(plans().size, 0);
    });
  });

  it('keeps nothing of somebody who disconnects their own server, and shows both while it is there', async () => {
    addToPlan({ title: 'In the cloud' }, today);
    sendTo('own', { base: h.url, token: await h.signIn(`own${people}@example.com`) });
    await openPlanner('own');
    await syncPlanner('own');
    const mine = addToPlan({ title: 'At home' }, today);
    assert.equal(homeBook()!.items.has(mine.id), true);
    assert.deepEqual(plan().todos.map((e) => e.item.title), ['In the cloud', 'At home']);
    // A change stays where the thing is.
    changePlan([changeItem(find(plans(), 'In the cloud'), { title: 'Still in the cloud' }, Date.now() + 1)]);
    assert.equal(homeBook()!.items.size, 1);
    await forgetPlanner('own');
    assert.deepEqual(plan().todos.map((e) => e.item.title), ['Still in the cloud']);
    assert.deepEqual(await kv.keys('plan/own/'), []);
  });
});
