import {
  addDays,
  byOrder,
  contentColumn,
  dayOf,
  defaultCover,
  layoutDraft,
  newId,
  newPlanItem,
  pageHeading,
  seedBounds,
  seedElements,
  starterPages,
  tickItem,
  weekdayOf,
  type DraftBlock,
  type Page,
  type PageElement,
  type PlanItem,
  type PlanWords,
} from '@frog/core';
import { readEnv } from './env';
import { createServices } from './server';

type Sheet = [title: string, template: string, ...blocks: DraftBlock[]];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The shelf from the design: name, pages, age and favourites, with a little real writing in each. */
const SHELF: { title: string; pages: number; age: number; favorite?: boolean; sheets: Sheet[] }[] = [
  { title: 'Plant biology', pages: 12, age: 0, favorite: true, sheets: [] },
  {
    title: 'Design studio',
    pages: 8,
    age: 2 * HOUR,
    sheets: [
      ['Poster ideas', 'dots', { type: 'bullets', items: ['One big frog, lots of quiet space', 'Two greens and a warm coral', 'Hand-lettered title, small sans details'] }],
      ['Critique notes', 'cornell', { type: 'text', text: 'The headline is clear from across the room. The date is not.' }, { type: 'checklist', items: ['Make the date twice as big', 'Try a paler background'] }],
    ],
  },
  {
    title: 'Travel journal',
    pages: 24,
    age: DAY,
    favorite: true,
    sheets: [
      ['Lisbon, day one', 'ruled', { type: 'text', text: 'Tiles everywhere. We took the slow tram up the hill and walked all the way down again.' }, { type: 'sticky', text: 'Go back for the custard tarts!' }],
      ['Packing list', 'checklist', { type: 'checklist', items: ['Passport', 'Sketchbook and two pens', 'Good shoes', 'Sun cream'] }],
    ],
  },
  {
    title: 'Linear algebra',
    pages: 16,
    age: 4 * DAY,
    sheets: [
      ['Span and basis', 'square', { type: 'text', text: 'A basis is a set of vectors that reaches everything in the space, with none to spare.' }, { type: 'question', text: 'Can three vectors in a plane be independent?' }],
      ['Dot product', 'square', { type: 'table', columns: ['Sign', 'Angle', 'Meaning'], rows: [['> 0', 'under 90°', 'pointing the same way'], ['= 0', '90°', 'at right angles'], ['< 0', 'over 90°', 'pointing apart']] }],
    ],
  },
  { title: 'Daily pages', pages: 34, age: 11 * DAY, favorite: true, sheets: [['Friday', 'ruled', { type: 'text', text: 'Woke up early. The pond was completely still. Three good things: quiet, coffee, the long way to work.' }]] },
  { title: 'Ocean life', pages: 12, age: 13 * DAY, sheets: [['Zones of the sea', 'blank', { type: 'bullets', items: ['Sunlight zone: down to 200 m', 'Twilight zone: 200 to 1000 m', 'Midnight zone: below 1000 m'] }]] },
  { title: 'Book club', pages: 8, age: 13.1 * DAY, sheets: [['Next month', 'ruled', { type: 'question', text: 'Did the narrator ever tell us the truth?' }]] },
  { title: 'Product ideas', pages: 24, age: 13.2 * DAY, sheets: [['Small and useful', 'dots', { type: 'bullets', items: ['A lamp that follows the sun', 'A bag that stands up by itself'] }]] },
  { title: 'Field notes', pages: 16, age: 13.3 * DAY, sheets: [['Pond, north bank', 'ruled', { type: 'table', columns: ['Time', 'Seen'], rows: [['06:10', 'Heron'], ['06:35', 'Two tree frogs']] }]] },
  { title: 'Poetry', pages: 34, age: 13.4 * DAY, sheets: [['Rain', 'blank', { type: 'text', text: 'The gutter hums\na note it learned\nfrom the river.' }]] },
];

/** The planner: how many days from today, what, and whether it is done. */
const PLAN: [days: number | null, words: PlanWords, done?: boolean][] = [
  [0, { title: 'Finish the lab report', frog: true, length: 90, note: 'The results and one page of discussion.' }],
  [0, { title: 'Biology lecture', minute: 9 * 60, length: 90 }],
  [0, { title: 'Lunch with Maya', minute: 12 * 60 + 30, length: 60 }],
  [0, { title: 'Swimming', minute: 17 * 60 + 30, length: 60 }],
  [0, { title: 'Read chapter 8', length: 45 }],
  [0, { title: 'Buy watercolor paper' }],
  [0, { title: 'Email the course office' }, true],
  [-1, { title: 'Return the microscope' }],
  [-3, { title: 'Pay the studio fee' }],
  [-1, { title: 'Outline the lab report', frog: true }, true],
  [1, { title: 'Draw the leaf diagram', frog: true, length: 60 }],
  [1, { title: 'Critique', minute: 14 * 60, length: 120 }],
  [2, { title: 'Dentist', minute: 10 * 60 + 15, length: 45 }],
  [2, { title: 'Hand in the lab report', frog: true }],
  [3, { title: 'Problem set 4' }],
  [4, { title: 'Train to Lisbon', minute: 8 * 60 + 20, length: 175 }],
  [6, { title: 'Book club', minute: 19 * 60, length: 90 }],
  [9, { title: 'Linear algebra exam', minute: 9 * 60, length: 120 }],
  [null, { title: 'Press some flowers' }],
  [null, { title: 'Visit the botanical garden' }],
];

const FILLERS = ['blank', 'ruled', 'dots', 'square', 'cornell', 'checklist', 'weekly'];

const env = readEnv();
const s = createServices(env);
const email = 'jules@example.com';
const old = s.store.userByEmail(email);
if (old) s.store.deleteUser(old);
env.ownerEmail = email;
const { user } = s.store.ensureUser(email, 'Jules Lee');
for (const n of s.store.shelf(user)) {
  s.store.setTrashed(n.id, { user, link: null }, true);
  s.store.deleteForever(n.id, { user, link: null });
}

const now = Date.now();
SHELF.forEach((book, i) => {
  const at = now - book.age;
  const content: { page: Page; elements: PageElement[] }[] = i === 0 ? starterPages(at, () => newId()) : [];
  for (const [title, template, ...blocks] of book.sheets) {
    const column = contentColumn(template);
    const heading = pageHeading(title, column);
    const under = seedBounds(heading)!;
    const seeds = [...heading, ...layoutDraft(blocks, column, under.y + under.h + 30, () => newId())[0]!];
    const page: Page = { id: newId(), title, template, order: content.length + 1, createdAt: at, updatedAt: at };
    content.push({ page, elements: template === 'checklist' ? seedElements(heading, page.id, 1, at, () => newId()) : seedElements(seeds, page.id, 1, at, () => newId()) });
  }
  while (content.length < book.pages) {
    const template = FILLERS[content.length % FILLERS.length]!;
    content.push({ page: { id: newId(), title: '', template, order: content.length + 1, createdAt: at, updatedAt: at }, elements: [] });
  }
  const { id } = s.store.createNotebook(user, { id: newId(), title: book.title, cover: defaultCover(i), content });
  s.db.run('UPDATE notebooks SET created_at = ?, updated_at = ?, meta_at = ? WHERE id = ?', at, at, at, id);
  if (book.favorite) s.store.setFavorite(id, { user, link: null }, true);
});

const today = dayOf(now);
const [biology] = s.store.shelf(user).filter((n) => n.title === SHELF[0]!.title);
const plan = PLAN.map(([days, words, done], i): PlanItem => {
  const date = days === null ? null : addDays(today, days);
  const item = newPlanItem(words, { id: newId(), date, order: i, now: now - DAY });
  if (words.title === 'Finish the lab report') Object.assign(item, { notebookId: biology!.id, pageId: s.store.pages(biology!.id).sort(byOrder)[0]!.id });
  return done ? tickItem(item, date, true, now) : item;
});
const from = addDays(today, -7);
plan.push(
  newPlanItem({ title: 'Water the plants', repeat: { every: 'week', gap: 1, days: [1, 4], until: null } }, { id: newId(), date: from, order: 30, now: now - DAY }),
  newPlanItem({ title: 'Morning pages', minute: 7 * 60 + 30, length: 20, check: true, repeat: { every: 'day', gap: 1, days: [], until: null } }, { id: newId(), date: from, order: 31, now: now - DAY }),
  newPlanItem({ title: 'Studio time', minute: 15 * 60, length: 120, repeat: { every: 'week', gap: 1, days: [weekdayOf(addDays(today, 1)), weekdayOf(addDays(today, 5))], until: null } }, { id: newId(), date: addDays(today, 5), order: 32, now: now - DAY }),
);
s.planner.apply(user, plan.map((item) => ({ op: 'item', item })));
s.db.close();
console.log(`Demo shelf ready. Start the app and sign in as ${email}. The code appears in the server log and in the app.`);
