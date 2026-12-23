import assert from 'node:assert/strict';
import { APP, call, notebook, PHONE, scenario, until } from './helpers.mjs';

/** In New York, where everybody in these tests lives, it is ten in the morning. */
const WEDNESDAY = { now: '2026-03-04T10:00:00-05:00' };

const field = ({ page }) => page.getByRole('textbox', { name: 'Add something to your planner' });
const heading = ({ page }, words) => page.getByRole('heading', { name: words, level: 1 }).waitFor();
const box = ({ page }, title) => page.getByRole('checkbox', { name: title, exact: true });
const done = (item) => Object.values(item.ticks).some((at) => at > 0);
/** A part of the day, such as "To do". */
const card = ({ page }, title) => page.getByRole('region', { name: title });
const add = async (person, ...lines) => {
  await field(person).click();
  for (const words of lines) {
    await person.page.keyboard.type(words);
    await person.page.keyboard.press('Enter');
  }
};
const openPlanner = async (person, at = '') => {
  await person.signIn('/plan' + at);
  await field(person).waitFor();
};
/** What the server knows, once it says what the test waits for. */
const planned = (person, ready, what) =>
  until(
    async () => {
      const { items } = await person.call('GET', '/plan/changes?since=0');
      const by = Object.fromEntries(items.map((i) => [i.title, i]));
      return ready(by, items) && by;
    },
    what ?? 'the server to have the plan',
  );

scenario('a day is planned from the keyboard, the frog first', async (join) => {
  const maya = await join('maya', WEDNESDAY);
  await maya.signIn();
  await maya.page.getByRole('tab', { name: 'Planner' }).click();
  await heading(maya, /^Today, Wednesday, March 4/);
  await maya.page.getByRole('textbox', { name: 'Name the frog of the day' }).fill('Finish the lab report');
  await maya.page.keyboard.press('Enter');
  await box(maya, 'Finish the lab report').waitFor();

  await maya.page.locator('body').press('n');
  await maya.page.keyboard.type('Read chapter 8');
  await maya.page.keyboard.press('Enter');
  await maya.page.keyboard.type('Swimming 5:30pm for 1 hour');
  await maya.page.getByText('Today, 5:30 – 6:30 PM').waitFor();
  await maya.page.keyboard.press('Enter');
  await maya.page.keyboard.type('Essay draft Friday 3pm');
  await maya.page.keyboard.press('Enter');
  await maya.page.getByText('“Essay draft” is planned for Fri, Mar 6.').waitFor();
  await maya.button('Show').click();
  await heading(maya, /^Friday, March 6/);
  await maya.button(/^Edit Essay draft, 3:00 PM/).waitFor();
  await maya.page.goBack();

  await maya.button('Add something at 1:00 PM').click();
  await maya.page.getByRole('textbox', { name: 'What do you want to do?' }).fill('Call with Ada');
  await maya.button('Add').click();
  await maya.button(/^Edit Call with Ada, 1:00 PM/).waitFor();

  await box(maya, 'Finish the lab report').click();
  await maya.page.getByText('Frog done. The rest is easy.').waitFor();
  await heading(maya, /^Today, Wednesday, March 4 · 1 of 2 done/);
  const plan = await planned(maya, (p) => p['Call with Ada'] && done(p['Finish the lab report']));
  assert.deepEqual(
    Object.values(plan).map((i) => [i.title, i.date, i.minute, i.length, i.check, i.frog]).sort(),
    [
      ['Call with Ada', '2026-03-04', 780, null, false, false],
      ['Essay draft', '2026-03-06', 900, null, false, false],
      ['Finish the lab report', '2026-03-04', null, null, true, true],
      ['Read chapter 8', '2026-03-04', null, null, true, false],
      ['Swimming', '2026-03-04', 1050, 60, false, false],
    ],
  );
});

scenario('what was not done waits on the next day', async (join) => {
  const noor = await join('noor', WEDNESDAY);
  await openPlanner(noor);
  await add(noor, 'Call the bank', 'Pay the rent', 'Water the plants every day', 'Dentist 11am');
  await box(noor, 'Water the plants').click();
  await noor.page.clock.fastForward('24:00:00');
  await heading(noor, /^Today, Thursday, March 5/);
  const old = card(noor, 'Left from before');
  await old.getByRole('checkbox').nth(1).waitFor();
  // Something that repeats is not left over, it is simply there again. And an appointment has passed.
  assert.equal(await old.getByRole('checkbox').count(), 2);
  assert.equal(await box(noor, 'Water the plants').getAttribute('aria-checked'), 'false');
  assert.equal(await noor.page.getByText('Dentist').count(), 0);

  await noor.button('Move all to today').click();
  await old.waitFor({ state: 'detached' });
  await noor.page.getByText('2 things moved to today.').waitFor();
  await noor.button('Undo').click();
  await old.waitFor();

  await noor.button('Options for Pay the rent').click();
  await noor.item(/^Move to tomorrow/).click();
  await box(noor, 'Call the bank').click();
  await old.waitFor({ state: 'detached' });
  const plan = await planned(noor, (p) => done(p['Call the bank']));
  assert.deepEqual([plan['Call the bank'].date, plan['Pay the rent'].date], ['2026-03-05', '2026-03-06'], 'it counts for the day it was done');
});

scenario('one day of something that repeats can be different', async (join) => {
  const sam = await join('sam', WEDNESDAY);
  await openPlanner(sam);
  await add(sam, 'Run every day at 7am');
  // It is ten already, so the first time is tomorrow.
  await sam.page.getByText('“Run” is planned for tomorrow.').waitFor();
  await sam.button('Show').click();
  await sam.button(/^Edit Run, 7:00 AM, Every day/).click();
  await sam.page.getByRole('radio', { name: 'Only Mar 5' }).click();
  await sam.button(/^Time: 7:00 AM/).click();
  await sam.page.getByRole('textbox', { name: 'Type a time' }).fill('8.30');
  await sam.page.keyboard.press('Enter');
  await sam.button('Save').click();
  await sam.button(/^Edit Run, 8:30 AM/).waitFor();
  assert.equal(await sam.button(/^Edit Run, 7:00 AM/).count(), 0);

  // Every other day is as before, until somebody ends it.
  await sam.button('Next day').click();
  await heading(sam, /^Friday/);
  await sam.button(/^Edit Run, 7:00 AM/).waitFor();
  await sam.button('Saturday, March 7, 1 appointment').click();
  await sam.button(/^Edit Run/).click();
  await sam.button('Delete').click();
  await sam.item('From March 7 on').click();
  await sam.page.getByText('“Run” ends before March 7.').waitFor();
  await sam.button('Saturday, March 7, nothing planned').waitFor();
  await sam.button('Friday, March 6, 1 appointment').waitFor();
  await sam.button('Undo').click();
  await sam.button('Saturday, March 7, 1 appointment').waitFor();
  const plan = await planned(sam, (_, items) => items.length === 2 && items.every((i) => !i.repeat || !i.repeat.until));
  assert.ok(plan.Run);
});

scenario('a week and a month show what is planned, and the way back leads there', async (join) => {
  const lee = await join('lee', WEDNESDAY);
  await openPlanner(lee);
  await add(lee, 'Choir every Thursday 7pm', 'Hand in the essay March 20', 'Buy paint someday');
  await lee.page.getByRole('radio', { name: 'Week' }).click();
  await heading(lee, /^This week, March 1 – 7/);
  await lee.button(/^Edit Choir, 7:00 PM/).waitFor();
  await lee.button('Add something on Friday, March 6').click();
  await lee.page.getByRole('textbox', { name: 'What do you want to do?' }).fill('Laundry');
  await lee.page.keyboard.press('Enter');
  await box(lee, 'Laundry').click();

  await lee.page.locator('body').press('ArrowRight');
  await heading(lee, /^Next week, March 8 – 14/);
  await lee.page.locator('body').press('m');
  await heading(lee, /^March, 2026/);
  assert.equal(await lee.page.getByRole('button', { name: /^Edit Choir/ }).count(), 5, 'also on April 2, at the end of the last week');
  await lee.button('Friday, March 20, 1 to do').click();
  await heading(lee, /^Friday, March 20/);
  await lee.button(/^Edit Hand in the essay/).waitFor();
  await lee.page.goBack();
  await heading(lee, /^March, 2026/);

  // The address says what is shown, so it can be kept and opened again.
  await lee.page.goto(`${APP}/plan?view=week&day=2026-03-20`);
  await heading(lee, /^In 2 weeks, March 15 – 21/);
  await box(lee, 'Hand in the essay').waitFor();
  assert.equal(await lee.page.title(), 'In 2 weeks · Planner');
  await lee.button('Today', true).click();
  await heading(lee, /^This week/);
  assert.equal(await box(lee, 'Laundry').getAttribute('aria-checked'), 'true');
});

scenario('Pip plans for an exam, in the planner and next to a notebook', async (join) => {
  const ivy = await join('ivy', WEDNESDAY);
  await openPlanner(ivy);
  await ivy.button('Plan with Pip').click();
  await ivy.page.getByRole('textbox', { name: 'What do you want to plan?' }).fill('My biology exam is in a week');
  await ivy.page.keyboard.press('Enter');
  await ivy.page.getByText('Study plan for biology').waitFor();
  assert.deepEqual((await ivy.call('GET', '/plan/changes?since=0')).items, [], 'nothing is planned before she says so');
  await ivy.button('Add to planner').click();
  const plan = await planned(ivy, (_, items) => items.length === 5);
  assert.deepEqual([plan['Biology exam'].date, plan['Biology exam'].minute, plan['Read chapter 8'].frog], ['2026-03-11', 540, true]);
  await ivy.page.getByText('In your planner', { exact: true }).waitFor();
  await ivy.button('Undo').click();
  await planned(ivy, (_, items) => items.length === 0, 'the plan to be gone');
  await ivy.button('Add to planner').click();
  await ivy.page.getByRole('complementary').getByRole('button', { name: 'Show' }).click();
  await heading(ivy, /^Tomorrow, Thursday, March 5/);
  await box(ivy, 'Read chapter 8').waitFor();

  const { id } = await notebook(await ivy.token(), 'Biology');
  await ivy.visit(id);
  await ivy.button('Ask Pip').click();
  await ivy.page.getByRole('textbox', { name: /^Ask about/ }).fill('When should I study for the exam?');
  await ivy.page.keyboard.press('Enter');
  await ivy.button('Add to planner').click();
  await planned(ivy, (_, items) => items.length === 10);
  await ivy.page.getByRole('complementary').getByRole('button', { name: 'Show' }).click();
  await heading(ivy, /^Tomorrow, Thursday, March 5/);
});

scenario('a day has a page that knows the plan, with room to draw around it', async (join) => {
  const ada = await join('ada', WEDNESDAY);
  await openPlanner(ada);
  await add(ada, 'Read chapter 8', 'Swimming 5:30pm for 1 hour');
  await ada.button('Open the page').click();
  const paper = ada.page.getByTestId('paper');
  await paper.getByText('Read chapter 8').waitFor();
  await paper.getByText(/Swimming/).waitFor();
  assert.match(await ada.page.title(), /^Wed, Mar 4, 2026/);
  const id = new URL(ada.page.url()).pathname.split('/').at(-1);
  await ada.settled();
  await ada.button(/^Pen/).click();
  await ada.drag([700, 620], [900, 660], [1000, 600]);
  const drawn = await ada.stored(id, (b) => b.elements.some((e) => e.type === 'stroke'), 'the drawing');
  assert.equal(drawn.pages.length, 1);

  await ada.button('Back to the planner').click();
  await box(ada, 'Read chapter 8').click();
  await add(ada, 'Buy stamps');
  await ada.button('Open the page').click();
  await paper.getByText('Buy stamps').waitFor();
  const { elements } = await ada.stored(id, (b) => b.elements.some((e) => e.text === 'Buy stamps'));
  assert.ok(elements.some((e) => e.type === 'stroke'), 'the drawing stays');

  // Another day is another page in the same notebook.
  await ada.button('Back to the planner').click();
  await ada.button('Next day').click();
  await ada.button('Open the page').click();
  await ada.stored(id, (b) => b.pages.length === 2);
  await ada.button('Back to the planner').click();
  await heading(ada, /^Tomorrow/);
});

scenario('planning goes on without a connection, and other devices catch up', async (join) => {
  const phone = await join('kim', { ...PHONE, ...WEDNESDAY });
  await openPlanner(phone);
  await add(phone, 'Pack the bag');
  await planned(phone, (p) => p['Pack the bag']);
  const laptop = await join('kim', { ...WEDNESDAY, email: phone.email });
  await openPlanner(laptop);
  await box(laptop, 'Pack the bag').waitFor();

  const before = await box(phone, 'Pack the bag').boundingBox();
  await phone.context.setOffline(true);
  await add(phone, 'Find the passport');
  await phone.page.getByText(/^You are offline/).waitFor();
  assert.deepEqual(await box(phone, 'Pack the bag').boundingBox(), before, 'nothing moves away from a finger that is about to press it');
  await box(phone, 'Pack the bag').tap();
  await laptop.button('Edit Pack the bag').click();
  await laptop.page.getByRole('textbox', { name: 'What do you want to do?' }).fill('Pack both bags');
  await laptop.button('Save').click();
  await planned(laptop, (p) => p['Pack both bags']);

  await phone.context.setOffline(false);
  for (const person of [phone, laptop]) {
    await until(async () => (await box(person, 'Pack both bags').getAttribute('aria-checked')) === 'true', 'the tick of one and the words of the other');
    await box(person, 'Find the passport').waitFor();
  }
}, { allow: /ERR_INTERNET_DISCONNECTED|WebSocket/ });

scenario('what was planned in the last moment is there the next time', async (join) => {
  const ben = await join('ben', WEDNESDAY);
  await openPlanner(ben);
  for (const title of ['Lock the door', 'Feed the cat']) {
    await add(ben, title);
    await ben.page.reload();
    await box(ben, title).waitFor();
  }
  await planned(ben, (_, items) => items.length === 2);

  // A phone hears of it, too, although nobody opens this tab again.
  const token = await ben.token();
  await add(ben, 'Water the plants');
  await ben.page.close();
  await until(async () => (await call(token, 'GET', '/plan/changes?since=0')).items.length === 3, 'the last change to arrive');
});

scenario('the planner works on a phone', async (join) => {
  const max = await join('max', { ...PHONE, ...WEDNESDAY });
  await max.signIn();
  await max.page.getByRole('tab', { name: 'Planner' }).tap();
  await add(max, 'Read chapter 8', 'Buy stamps', 'Sort the photos', 'Dinner with Ada 7pm');
  await max.page.keyboard.press('Escape');
  await field(max).blur();

  // A menu near the lower edge opens upward, so that all of it can be reached.
  await max.button('Options for Sort the photos').tap();
  const last = await max.item('Delete').boundingBox();
  assert.ok(last.y + last.height < 844, 'the last entry is in the window');
  await max.item('Make it today’s frog').tap();
  await max.page.getByText('Do this first.').waitFor();

  await max.button('Options for Buy stamps').tap();
  await max.item('Move to someday').tap();
  await max.page.getByText('Moved to Someday.').waitFor();
  await max.button('Someday, 1').tap();
  await box(max, 'Buy stamps').tap();
  await until(async () => (await max.button('Someday, 1').count()) === 0, 'it to be done today');

  await max.page.getByRole('radio', { name: 'Month' }).tap();
  await max.button('Friday, March 13, nothing planned').tap();
  await max.button('Add something').tap();
  await max.page.getByRole('textbox', { name: 'What do you want to do?' }).fill('Flea market');
  await max.button(/^Repeat/).tap();
  await max.item('Every 2 weeks on Friday').tap();
  await max.button('Add').tap();
  await max.button('Friday, March 27, 1 to do').waitFor();
  const plan = await planned(max, (p) => p['Flea market'] && p['Sort the photos'].frog && p['Buy stamps'].date);
  assert.deepEqual([plan['Buy stamps'].date, plan['Flea market'].repeat.gap], ['2026-03-04', 2]);
  assert.equal(await max.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'nothing sticks out at the side');
});

scenario('what lands out of sight is announced, with a way to it', async (join) => {
  const lou = await join('lou', { ...PHONE, ...WEDNESDAY });
  const { page } = lou;
  await openPlanner(lou);
  await add(lou, 'Read chapter 8');
  await box(lou, 'Read chapter 8').waitFor();
  assert.equal(await lou.button('Show').count(), 0, 'nothing is said about what everybody can see');

  await add(lou, 'Lecture 9am', 'Lunch 12pm', 'Seminar 2pm', 'Studio 4pm', 'Dinner 7pm', 'Water the cactus');
  const message = page.getByText('“Water the cactus” is on your list.');
  await message.waitFor();
  assert.equal(await page.getByRole('button', { name: 'Show' }).count(), 1, 'one message at a time');
  const [words, bar] = [await message.boundingBox(), await page.getByRole('tablist').boundingBox()];
  assert.ok(words.y + words.height < bar.y, 'the tabs can still be used');
  await lou.button('Show').tap();
  const row = box(lou, 'Water the cactus');
  await until(async () => (await row.boundingBox()).y < 600, 'the list to scroll there');
});

/** A busy phone hands over several taps in one go and draws afterwards. */
const tap = (button, times) =>
  button.evaluate((el, n) => {
    while (n--) el.click();
  }, times);

scenario('quick taps on an arrow all count', async (join) => {
  const lou = await join('lou', WEDNESDAY);
  const { page } = lou;
  await openPlanner(lou);
  await tap(lou.button('Next day'), 3);
  await heading(lou, /^Saturday, March 7/);
  await tap(lou.button('Previous day'), 4);
  await heading(lou, /^Yesterday, Tuesday, March 3/);
  await page.getByRole('radio', { name: 'Week' }).click();
  await tap(lou.button('Next week'), 2);
  await heading(lou, /^In 2 weeks/);
  await page.getByRole('radio', { name: 'Month' }).click();
  await tap(lou.button('Next month'), 2);
  await heading(lou, /^May, 2026/);

  await page.getByRole('radio', { name: 'Day' }).click();
  await lou.button('Add something at 1:00 PM').click();
  await lou.button(/^Day: /).click();
  await tap(lou.button('Next month'), 3);
  await page.getByText('August 2026').waitFor();
});

scenario('pressing twice adds one thing, and one Undo brings back what was deleted', async (join) => {
  const kim = await join('kim', WEDNESDAY);
  await openPlanner(kim);
  await field(kim).fill('Buy stamps');
  await tap(kim.button('Add'), 2);
  await box(kim, 'Buy stamps').waitFor();
  await kim.button('Add something at 1:00 PM').click();
  await kim.page.getByRole('textbox', { name: 'What do you want to do?' }).fill('Call with Ada');
  await tap(kim.button('Add'), 2);
  await kim.button(/^Edit Call with Ada/).waitFor();
  await planned(kim, (p) => p['Buy stamps'] && p['Call with Ada']);

  await kim.button('Options for Buy stamps').click();
  await tap(kim.item('Delete'), 2);
  await box(kim, 'Buy stamps').waitFor({ state: 'detached' });
  await planned(kim, (p) => !p['Buy stamps']);
  await kim.button('Undo').click();
  await box(kim, 'Buy stamps').waitFor();
  let titles = [];
  await planned(kim, (p, items) => (titles = items.map((i) => i.title)) && p['Buy stamps']);
  assert.deepEqual(titles.sort(), ['Buy stamps', 'Call with Ada']);
});

scenario('a reminder comes up in time, wherever somebody is in the app', async (join) => {
  const zoe = await join('zoe', WEDNESDAY);
  await openPlanner(zoe);
  await add(zoe, 'Dentist 10:20am', 'Lunch 12pm');
  await planned(zoe, (p) => p.Dentist?.remind === 10);
  await zoe.page.getByRole('tab', { name: 'Shelf' }).click();
  await zoe.button(/^Plant biology/).first().waitFor();
  await zoe.page.clock.fastForward('10:30');
  await zoe.page.getByText('Dentist: Today at 10:20 AM').waitFor();
  assert.equal(await zoe.page.getByText(/^Lunch: /).count(), 0);
  await zoe.button('Show').click();
  await zoe.button(/^Edit Dentist, 10:20 AM/).waitFor();
});

scenario('a page or a notebook leads to a plan, and the plan back to it', async (join) => {
  const eli = await join('eli', WEDNESDAY);
  await eli.signIn();
  const { id, pages } = await notebook(await eli.token(), 'Essay', [{ title: 'Outline' }]);
  await eli.visit(id);
  await eli.button('Options for 01 Outline').click();
  await eli.item('Add to planner').click();
  await eli.button('Add').click();
  await eli.page.getByText(/is planned for today\.$/).waitFor();
  await eli.button('Show').click();
  await eli.button(/^Edit Outline/).click();
  await eli.button('Open Essay').click();
  await eli.page.waitForURL(`**/n/${id}*`);
  const plan = await planned(eli, (p) => p.Outline);
  assert.deepEqual([plan.Outline.notebookId, plan.Outline.pageId], [id, pages[0].id]);
});
