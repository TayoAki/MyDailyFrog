import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, beforeEach, describe, it } from 'node:test';
import { addDays, dayOf, newId, newPlanItem, tickItem, type ChatMessage, type LiveEvent, type PlanChanges, type PlanItem, type PlanWords } from '@frog/core';
import { WebSocket } from 'ws';
import { Db } from '../src/db';
import { boot, events, fake, newNotebook, PNG, streamAnswer, type Harness } from './helpers';

const TODAY = dayOf();
const thing = (title: string, words: Partial<PlanWords> = {}, over: Partial<PlanItem> = {}): PlanItem => ({
  ...newPlanItem({ title, ...words }, { id: newId(), date: TODAY, order: 1, now: Date.now() - 60_000 }),
  ...over,
});
const put = (item: PlanItem) => ({ op: 'item', item });

let h: Harness;
let claude: Awaited<ReturnType<typeof fake>>;
let script: [content: Parameters<typeof streamAnswer>[1], stop: string][] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let asked: any[] = [];
let token: string;
let person = 0;

before(async () => {
  claude = await fake((_req, body, res) => {
    asked.push(JSON.parse(String(body)));
    streamAnswer(res, ...(script.shift() ?? [[{ type: 'text', text: 'Ribbit.' }], 'end_turn']));
  });
  h = await boot({ PIP_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test', PIP_BASE_URL: claude.url });
});
after(async () => {
  await h.close();
  claude.close();
});
beforeEach(async () => {
  script = [];
  asked = [];
  token = await h.signIn(`planner${person++}@example.com`);
});

const sync = async (ops: object[], since = 0, as = token): Promise<PlanChanges> => {
  const { status, body } = await h.call('POST', '/api/plan/sync', { token: as, json: { ops, since } });
  assert.equal(status, 200, JSON.stringify(body));
  return body;
};
const pull = async (since = 0, as = token): Promise<PlanChanges> => (await h.call('GET', `/api/plan/changes?since=${since}`, { token: as })).body;

describe('a planner on several devices', () => {
  it('shows on one device what was planned on the other', async () => {
    const essay = thing('Outline the essay');
    const first = await sync([put(essay)]);
    assert.deepEqual([first.full, first.items.map((i) => i.title)], [true, ['Outline the essay']]);
    const dentist = thing('Dentist', { minute: 900 });
    const next = await sync([put(dentist)], first.rev);
    assert.deepEqual([next.full, next.items.map((i) => i.title), next.rev], [false, ['Dentist'], first.rev + 1]);
    assert.equal((await pull()).items.length, 2);
    assert.deepEqual((await pull(next.rev)).items, []);
  });

  it('tells the other devices that something changed, and only when it did', async () => {
    const heard: LiveEvent[] = [];
    const ws = new WebSocket(`${h.url.replace('http', 'ws')}/api/live`);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token })));
    ws.on('message', (m) => heard.push(JSON.parse(String(m))));
    while (!heard.length) await new Promise((r) => setTimeout(r, 5));
    const item = thing('Water the plants');
    const { rev } = await sync([put(item)]);
    assert.equal((await sync([put(item)], rev)).rev, rev);
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(heard.filter((e) => e.type === 'plan'), [{ type: 'plan', rev }]);
    ws.close();
  });

  it('keeps a tick from one device and new words from another', async () => {
    const item = thing('Read');
    await sync([put(item)]);
    // Neither of the two had a connection at the time.
    const phone = tickItem(item, TODAY, true, Date.now() - 5000);
    const tablet = { ...item, title: 'Read chapter 8', updatedAt: Date.now() - 9000 };
    await sync([put(phone)]);
    const [both] = (await sync([put(tablet)])).items;
    assert.equal(both!.title, 'Read chapter 8');
    assert.ok(both!.ticks['once']! > 0);
  });

  it('keeps the newest words, whatever order devices come back in', async () => {
    const item = thing('New', {}, { updatedAt: Date.now() - 1000 });
    await sync([put(item)]);
    await sync([put({ ...item, title: 'Old', updatedAt: item.updatedAt - 5000 })]);
    assert.equal((await pull()).items[0]!.title, 'New');
  });

  it('deletes things everywhere, unless they were changed later', async () => {
    const item = thing('Call the bank');
    const { rev } = await sync([put(item)]);
    const at = Date.now() - 1000;
    assert.deepEqual((await sync([{ op: 'item.delete', id: item.id, at }], rev)).deleted, [item.id]);
    // A device that was away does not bring it back, but undo does.
    await sync([put({ ...item, title: 'Call the bank again', updatedAt: at - 1 })]);
    assert.equal((await pull()).items.length, 0);
    await sync([put({ ...item, updatedAt: at + 1 })]);
    assert.equal((await pull()).items.length, 1);
    await sync([{ op: 'item.delete', id: item.id, at: at - 1 }]);
    assert.equal((await pull()).items.length, 1);
  });

  it('tells a device when something is not the way it thinks', async () => {
    const item = thing('Call the bank');
    await sync([put(item)]);
    const at = Date.now() - 1000;
    const { rev } = await sync([{ op: 'item.delete', id: item.id, at }]);
    // It heard of the delete already, but sends an older change that was still waiting.
    const late = await sync([put({ ...item, title: 'Call the bank again', updatedAt: at - 1 })], rev);
    assert.deepEqual([late.items, late.deleted], [[], [item.id]]);
    const other = thing('Write to Maya', {}, { updatedAt: Date.now() });
    const next = await sync([put(other)], rev);
    const lost = await sync([{ op: 'item.delete', id: other.id, at: other.updatedAt - 1 }], next.rev);
    assert.deepEqual(lost.items.map((i) => i.title), ['Write to Maya']);
    assert.deepEqual((await sync([put(other)], next.rev)).items, []);
  });

  it('does not let a device with a fast clock win forever', async () => {
    const late = Date.now() + 86_400_000;
    const item = tickItem(thing('From the future', {}, { updatedAt: late }), TODAY, true, late);
    await sync([put(item)]);
    await new Promise((r) => setTimeout(r, 5));
    const [now] = (await sync([put({ ...tickItem({ ...item, ticks: {} }, TODAY, false, Date.now()), title: 'Now', updatedAt: Date.now() })])).items;
    assert.equal(now!.title, 'Now');
    assert.ok(now!.ticks['once']! < 0);
  });

  it('belongs to one person', async () => {
    const item = thing('Buy a present for Ana');
    const mine = await sync([put(item)]);
    const other = await h.signIn(`other${person}@example.com`);
    assert.deepEqual((await pull(0, other)).items, []);
    // Even with the same id, nothing of the first planner can be read or changed.
    await sync([put({ ...item, title: 'Mine now', updatedAt: Date.now() })], 0, other);
    assert.equal((await pull()).items[0]!.title, 'Buy a present for Ana');
    assert.notEqual((await pull(0, other)).notebookId, mine.notebookId);
    assert.equal((await pull()).notebookId, mine.notebookId);
    assert.equal((await h.call('GET', '/api/plan/changes')).status, 401);
  });

  it('refuses days that do not exist and things without a name', async () => {
    for (const bad of [{ date: '2026-02-30' }, { title: '  ' }, { minute: 1440 }, { ticks: { later: 5 } }, { skip: ['soon'] }]) {
      const { status, body } = await h.call('POST', '/api/plan/sync', { token, json: { ops: [put({ ...thing('x'), ...(bad as object) })], since: 0 } });
      assert.deepEqual([status, body.error.code], [400, 'bad_request'], JSON.stringify(bad));
    }
    assert.equal((await pull()).items.length, 0);
  });
});

const now = { day: TODAY, minute: 9 * 60 + 5, timezone: 'Europe/Sofia' };
const plan = (items: object[], over: object = {}) => ({ type: 'tool_use', id: 'tool_1', name: 'propose_plan', input: { message: 'Here is a plan for you.', title: 'Study plan', items, ...over } });
const ask = async (text: string, over: object = {}, at = '/api/plan') => {
  const res = await h.call('POST', `${at}/chat`, { token, json: { text, mode: 'ask', pageId: null, attachments: [], now, ...over } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const list = events(res.body);
  const last = list.at(-1)!;
  assert.equal(last.type, 'answer', JSON.stringify(last));
  return { list, message: (last as { message: ChatMessage }).message };
};
const seen = (body = asked.at(-1)) => body.messages.at(-1).content.at(-2).text as string;

describe('planning with Pip', () => {
  it('lets Pip see the day, the time and what is planned', async () => {
    await sync([
      put(thing('Finish the lab report', { frog: true })),
      put(thing('Biology\nlecture', { date: addDays(TODAY, 1), minute: 540, length: 90, repeat: { every: 'week', gap: 1, days: [], until: null } })),
      put(thing('Pay the rent', { date: addDays(TODAY, -2) })),
      put(thing('Learn to juggle', { date: null })),
      put(tickItem(thing('Breakfast'), TODAY, true, Date.now())),
    ]);
    const { message } = await ask('What does my week look like?');
    assert.equal(message.text, 'Ribbit.');
    assert.equal(message.plan, null);
    assert.match(seen(), new RegExp(`${TODAY}, 9:05 AM \\(Europe/Sofia\\)`));
    assert.match(seen(), /Left from before:\n1\. Pay the rent \(to do\)/);
    assert.match(seen(), /2\. Finish the lab report \(the frog of the day\)/);
    assert.match(seen(), /- Breakfast \(to do, done\)/);
    assert.match(seen(), /- 09:00-10:30 Biology lecture \(event, every \w+\)/);
    assert.match(seen(), /Someday:\n3\. Learn to juggle/);
    assert.deepEqual(asked[0].tools.map((t: { name: string }) => t.name), ['propose_plan', 'web_search']);
  });

  it('offers things for the planner, and can move what is there', async () => {
    const old = thing('Pay the rent', { date: addDays(TODAY, -2) });
    await sync([put(old)]);
    script = [
      [
        [
          plan([
            { number: 1, title: 'Pay the rent', date: TODAY, time: '10:00', kind: 'todo' },
            { title: 'Outline the essay', date: TODAY, kind: 'todo', frog: true, minutes: 60 },
            { title: 'Another frog', date: TODAY, kind: 'todo', frog: true },
            { title: 'Swimming', date: addDays(TODAY, 1), time: '18:30', kind: 'event', repeat: { every: 'week', days: ['tue', 'thu'] } },
            { title: 'Learn to juggle', date: 'someday', time: '08:00', kind: 'todo' },
          ]),
        ],
        'tool_use',
      ],
    ];
    const { list, message } = await ask('Plan my day');
    assert.ok(list.some((e) => e.type === 'status' && e.status === 'planning'));
    assert.equal(list.filter((e) => e.type === 'text').map((e) => (e as { text: string }).text).join(''), 'Here is a plan for you.');
    const items = message.plan!.items;
    assert.equal(message.plan!.title, 'Study plan');
    assert.deepEqual([items[0]!.id, items[0]!.minute], [old.id, 600]);
    assert.deepEqual(items.map((i) => i.frog), [false, true, false, false, false]);
    assert.deepEqual(items[3]!.repeat, { every: 'week', gap: 1, days: [2, 4], until: null });
    assert.equal(items[3]!.check, false);
    assert.deepEqual([items[4]!.date, items[4]!.minute], [null, null]);
    // Nothing is planned before the person says so.
    assert.equal((await pull()).items.length, 1);

    await h.call('POST', `/api/plan/chat/${message.id}/planned`, { token });
    await ask('Make it shorter');
    assert.match(asked.at(-1).messages[1].content[0].text, /for the planner, and they added it:\nStudy plan\n- .* 10:00 Pay the rent \(to do\)\n- .* Outline the essay \(frog, 60 minutes\)/);
  });

  it('asks again when a day does not exist', async () => {
    script = [
      [[plan([{ title: 'Exam', date: '2027-02-30', kind: 'event' }])], 'tool_use'],
      [[plan([{ title: 'Exam', date: '2027-02-28', kind: 'event' }])], 'tool_use'],
    ];
    const { list, message } = await ask('Remember my exam');
    assert.ok(list.some((e) => e.type === 'restart'));
    assert.equal(message.plan!.items[0]!.date, '2027-02-28');
    assert.match(asked[1].messages.at(-1).content[0].content, /items\.0\.date: Write the day as YYYY-MM-DD.*Call propose_plan again/);
  });

  it('also plans from a notebook, together with a page', async () => {
    const nb = await newNotebook(h, token);
    const at = `/api/notebooks/${nb.id}`;
    const page = { type: 'tool_use', id: 'tool_2', name: 'propose_page', input: { message: 'I made notes.', title: 'Skin', placement: 'new_page', blocks: [{ type: 'text', text: 'Frogs drink through their skin.' }] } };
    script = [[[page, plan([{ title: 'Quiz', date: TODAY, kind: 'event' }], { message: 'The quiz is in your plan.' })], 'tool_use']];
    const { message } = await ask('Make notes and plan the quiz', { pageId: nb.page.id }, at);
    assert.deepEqual([message.draft!.title, message.plan!.items[0]!.title], ['Skin', 'Quiz']);
    assert.equal(message.text, 'I made notes.\n\nThe quiz is in your plan.');
    await h.call('POST', `${at}/chat/${message.id}/added`, { token });
    const [, kept] = (await h.call('GET', `${at}/chat`, { token })).body.messages as ChatMessage[];
    assert.deepEqual([kept!.added, kept!.planned], [true, false]);
    // The conversation about the planner is a different one.
    assert.deepEqual((await h.call('GET', '/api/plan/chat', { token })).body.messages, []);
  });

  it('reads a timetable, and forgets it with the conversation', async () => {
    const id = `timetable-${person}`;
    assert.equal((await h.call('PUT', `/api/plan/files/${id}`, { token, body: PNG, type: 'image/png' })).status, 201);
    await ask('Put this in my planner', { attachments: [{ id, name: 'timetable.png', kind: 'image' }] });
    assert.equal(asked[0].messages[0].content[0].source.data, PNG.toString('base64'));
    // Somebody else cannot show Pip the same file.
    const mine = token;
    token = await h.signIn(`curious${person}@example.com`);
    await ask('Peek', { attachments: [{ id, name: 'x', kind: 'image' }] });
    assert.ok(!asked[1].messages[0].content.some((p: { type: string }) => p.type === 'image'));
    token = mine;
    assert.equal((await h.call('GET', `/files/${id}`)).status, 200);
    await h.call('DELETE', '/api/plan/chat', { token });
    assert.deepEqual((await h.call('GET', '/api/plan/chat', { token })).body.messages, []);
    assert.equal((await h.call('GET', `/files/${id}`)).status, 404);
  });

  it('goes by its own clock when an app does not say what time it is', async () => {
    await ask('Hello', { now: undefined });
    assert.match(seen(), new RegExp(`${new Date().toISOString().slice(0, 10)}.*\\(UTC\\)`));
  });
});

describe('a server from before there was a planner', () => {
  it('keeps conversations and files', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'frog-old-')), 'frog.db');
    new Db(file).close();
    // Back to how the first version was.
    const old = new DatabaseSync(file);
    old.exec(`
      DROP TABLE plan_items; DROP TABLE messages; DROP TABLE files;
      ALTER TABLE users DROP COLUMN plan_rev; ALTER TABLE users DROP COLUMN plan_notebook;
      CREATE TABLE messages (id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;
      CREATE INDEX messages_chat ON messages(notebook_id, user_id, created_at);
      CREATE TABLE files (id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE, mime TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL) STRICT;
      CREATE INDEX files_notebook ON files(notebook_id);
      INSERT INTO users VALUES ('user01', 'ana@example.com', 'Ana', 1);
      INSERT INTO notebooks (id, owner_id, title, cover, created_at, updated_at, meta_at, rev) VALUES ('book01', 'user01', 'Ponds', '{}', 1, 1, 1, 1);
      INSERT INTO messages VALUES ('b', 'book01', 'user01', '{"text":"first"}', 5), ('a', 'book01', 'user01', '{"text":"second"}', 5);
      INSERT INTO files VALUES ('photo1', 'book01', 'image/png', 9, 1);
      PRAGMA user_version = 1;
    `);
    old.close();
    const db = new Db(file);
    assert.deepEqual(db.all('SELECT data FROM messages WHERE user_id = ? AND notebook_id IS ? ORDER BY created_at, rowid', 'user01', 'book01').map((r) => (JSON.parse(r['data'] as string) as { text: string }).text), ['first', 'second']);
    assert.deepEqual({ ...db.get<object>('SELECT * FROM files') }, { id: 'photo1', notebook_id: 'book01', user_id: null, mime: 'image/png', size: 9, created_at: 1 });
    db.run('DELETE FROM notebooks');
    assert.equal(db.all('SELECT * FROM messages').length + db.all('SELECT * FROM files').length, 0);
    db.close();
    fs.rmSync(path.dirname(file), { recursive: true });
  });
});
