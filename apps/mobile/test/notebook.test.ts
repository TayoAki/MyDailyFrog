import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { newId, type Page, type PageElement, type TextElement } from '@frog/core';
import { boot, page, PNG, words, type Harness } from '../../server/test/helpers';
import { api, ApiError, type Remote } from '../src/data/api';
import { Notebook, unsentNotebooks } from '../src/data/notebook';
import * as files from './fakes/files';
import * as kv from './fakes/kv';

let h: Harness;
let token: string;
let offline = false;
let onSend: (() => void) | null = null;
const online = globalThis.fetch;
before(async () => {
  h = await boot({ SIGNUPS: 'open' });
  token = await h.signIn('ana@example.com');
  globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
    onSend?.();
    return offline ? Promise.reject(new TypeError('Failed to fetch')) : online(...args);
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = online;
  await h.close();
});

const remote = (over: Partial<Remote> = {}): Remote => ({ base: h.url, token, ...over });
const opened: Notebook[] = [];
const device = async (id: string, r = remote()) => {
  const n = new Notebook(id, r);
  opened.push(n);
  await n.open();
  return n;
};
after(() => Promise.all(opened.map((n) => n.close())));

async function fresh(): Promise<{ id: string; page: Page }> {
  const p = page();
  const { id } = await api.create(remote(), { id: newId(), title: 'Ponds', cover: { art: 'petals', turn: 0 }, content: [{ page: p, elements: [] }] });
  return { id, page: p };
}
const texts = (n: Notebook, pageId: string) => (n.state.elements[pageId] ?? []).map((el) => (el as TextElement).text);
const retext = (el: PageElement, text: string) => ({ ...(el as TextElement), text });

describe('a notebook on two devices', () => {
  it('passes edits from one to the other and leaves nothing unsent', async () => {
    const { id, page: p } = await fresh();
    kv.use('a');
    const a = await device(id);
    const b = await device(id);
    a.edit({ elements: [words(p.id, 'hello')] });
    assert.equal(a.state.saving, 'saving');
    await a.sync();
    assert.equal(a.state.saving, 'saved');
    assert.equal(a.unsent, false);
    await b.sync();
    assert.deepEqual(texts(b, p.id), ['hello']);
    b.edit({ remove: b.state.elements[p.id]! });
    await b.sync();
    await a.sync();
    assert.deepEqual(texts(a, p.id), []);
  });

  it('sends the last line from a tab that is closed, and again the next time', async () => {
    const { id, page: p } = await fresh();
    kv.use('laptop');
    const a = await device(id);
    a.edit({ elements: [words(p.id, 'one more thing')] });
    a.leave(true);
    await a.close();
    kv.use('phone');
    const b = await device(id);
    for (let i = 0; i < 100 && !texts(b, p.id).length; i++) await b.sync();
    assert.deepEqual(texts(b, p.id), ['one more thing']);

    kv.use('laptop');
    const again = new Notebook(id, remote());
    opened.push(again);
    await again.open();
    assert.deepEqual(texts(again, p.id), ['one more thing']);
    await again.sync();
    assert.equal(again.unsent, false);
  });

  it('sends the last line when the app goes to the background, also while another one is on its way', async (t) => {
    const { id, page: p } = await fresh();
    kv.use('pocket');
    const a = await device(id);
    // A phone stops all timers in the background.
    t.mock.timers.enable({ apis: ['setTimeout'] });
    a.edit({ elements: [words(p.id, 'one')] });
    onSend = () => {
      onSend = null;
      a.edit({ elements: [words(p.id, 'two')] });
      a.leave(false);
    };
    void a.sync();
    const end = Date.now() + 5000;
    while (a.unsent && Date.now() < end) await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.reset();
    kv.use('laptop');
    assert.deepEqual(texts(await device(id), p.id).sort(), ['one', 'two']);
  });

  it('does not redraw elements that only came back from the server', async () => {
    const { id, page: p } = await fresh();
    const a = await device(id);
    a.edit({ elements: [words(p.id, 'same')] });
    const list = a.state.elements[p.id];
    await a.sync();
    assert.equal(a.state.elements[p.id], list);
  });

  it('keeps an edit that was made while the last one was being sent', async () => {
    const { id, page: p } = await fresh();
    const a = await device(id);
    const el = words(p.id, 'one');
    a.edit({ elements: [el] });
    onSend = () => {
      onSend = null;
      a.edit({ elements: [retext(a.state.elements[p.id]![0]!, 'two')] });
    };
    await a.sync();
    assert.deepEqual(texts(a, p.id), ['two']);
    assert.equal(a.unsent, true);
    await a.sync();
    const b = await device(id);
    assert.deepEqual(texts(b, p.id), ['two']);
  });

  it('sends hundreds of edits in batches', async () => {
    const { id, page: p } = await fresh();
    const a = await device(id);
    a.edit({ elements: Array.from({ length: 950 }, (_, i) => words(p.id, `n${i}`)) });
    await a.sync();
    assert.equal(a.unsent, false);
    const b = await device(id);
    assert.equal(b.state.elements[p.id]!.length, 950);
  });

  it('skips one change the server refuses, and saves the rest', async () => {
    const { id, page: p } = await fresh();
    const a = await device(id);
    const bad = { ...words(p.id, 'bad'), color: 'not a colour' };
    a.edit({ elements: [words(p.id, 'one'), bad, words(p.id, 'two')] });
    const warn = console.warn;
    console.warn = () => {};
    await a.sync();
    console.warn = warn;
    assert.equal(a.unsent, false);
    const b = await device(id);
    assert.deepEqual(texts(b, p.id).sort(), ['one', 'two']);
  });
});

describe('without a connection', () => {
  it('keeps working, survives a restart and catches up later', async () => {
    const { id, page: p } = await fresh();
    kv.use('phone');
    const a = await device(id);
    offline = true;
    a.edit({ elements: [words(p.id, 'on the train')] });
    await a.sync();
    assert.equal(a.state.saving, 'offline');
    await a.close();
    assert.deepEqual(await unsentNotebooks(), [{ id, link: null }]);

    const again = await device(id);
    assert.deepEqual(texts(again, p.id), ['on the train']);
    await again.sync();
    assert.equal(again.unsent, true);
    offline = false;
    await again.sync();
    assert.equal(again.state.saving, 'saved');
    await again.writeDisk();
    assert.deepEqual(await unsentNotebooks(), []);

    kv.use('laptop');
    const b = await device(id);
    assert.deepEqual(texts(b, p.id), ['on the train']);
  });

  it('stores a change later when the device could not do it at first', async (t) => {
    const { id, page: p } = await fresh();
    kv.use('full phone');
    const a = await device(id);
    offline = true;
    const warn = t.mock.method(console, 'warn', () => {});
    a.edit({ elements: [words(p.id, 'before the tunnel')] });
    kv.refuse(1);
    await a.writeDisk();
    assert.equal(warn.mock.callCount(), 1);
    await a.close();

    const again = await device(id);
    offline = false;
    assert.deepEqual(texts(again, p.id), ['before the tunnel']);
  });

  it('can start a whole notebook, with a picture', async () => {
    kv.use('phone');
    offline = true;
    const p = page({ title: 'Trip' });
    const input = { id: newId(), title: 'Offline', cover: { art: 'rays' as const, turn: 0 }, content: [{ page: p, elements: [] }] };
    const n = new Notebook(input.id, remote());
    opened.push(n);
    await n.begin(input, { id: 'me', name: 'Ana' });
    const picture = newId();
    await n.addFile(picture, new Uint8Array(PNG), 'image/png');
    n.edit({ elements: [{ id: newId(), pageId: p.id, type: 'image', src: picture, x: 0, y: 0, w: 9, h: 9, z: 1, updatedAt: 0 }] });
    await n.sync();
    assert.equal(n.state.status, 'ready');
    offline = false;
    await n.sync();
    assert.equal(n.state.saving, 'saved');
    kv.use('laptop');
    const b = await device(input.id);
    assert.equal(b.state.elements[p.id]![0]!.type, 'image');
    assert.equal((await fetch(`${h.url}/files/${picture}`)).status, 200);
  });

  it('has the pictures too, on the device they were added on and on others', async () => {
    const { id, page: p } = await fresh();
    kv.use('camera phone');
    const n = await device(id);
    const picture = newId();
    await n.addFile(picture, new Uint8Array(PNG), 'image/png');
    n.edit({ elements: [{ id: newId(), pageId: p.id, type: 'image', src: picture, x: 0, y: 0, w: 9, h: 9, z: 1, updatedAt: 0 }] });
    await n.sync();
    assert.ok(files.localUri(picture), 'still here after it was sent');

    kv.use('tablet');
    await files.dropFiles();
    await device(id);
    // Nobody has looked at the page yet.
    for (let i = 0; i < 100 && !files.localUri(picture); i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(await files.readFile(picture), new Uint8Array(PNG));
  });

  it('leaves nothing behind when somebody signs out before an answer is here', async () => {
    const { id, page: p } = await fresh();
    kv.use('borrowed phone');
    const n = await device(id);
    const other = await device(id);
    other.edit({ elements: [words(p.id, 'private')] });
    await other.sync();
    await other.close();
    const answer = n.sync();
    await n.close();
    await kv.drop(await kv.keys(`nb/${id}/`));
    await answer;
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(await kv.keys(`nb/${id}/`), []);
  });

  it('says so when a notebook has never been on this device', async () => {
    const { id } = await fresh();
    kv.use('new phone');
    offline = true;
    const n = await device(id);
    assert.equal(n.state.status, 'unreachable');
    offline = false;
    await n.sync();
    assert.equal(n.state.status, 'ready');
  });
});

describe('undo', () => {
  it('goes back and forth, also after syncing', async () => {
    const { id, page: p } = await fresh();
    const a = await device(id);
    const el = words(p.id, 'a');
    a.edit({ elements: [el] });
    a.edit({ elements: [retext(a.state.elements[p.id]![0]!, 'b')] });
    a.edit({ remove: a.state.elements[p.id]! });
    await a.sync();
    assert.equal(a.undo()!.pageId, p.id);
    assert.deepEqual(texts(a, p.id), ['b']);
    a.undo();
    assert.deepEqual(texts(a, p.id), ['a']);
    a.redo();
    assert.deepEqual(texts(a, p.id), ['b']);
    await a.sync();
    const b = await device(id);
    assert.deepEqual(texts(b, p.id), ['b']);
    a.undo();
    a.undo();
    assert.equal(a.undo(), null);
    assert.deepEqual(texts(a, p.id), []);
    assert.equal(a.state.redoable, 3);
  });

  it('beats the deletion it reverses, even with a clock that is an hour slow', async () => {
    const { id, page: p } = await fresh();
    const fast = await device(id);
    fast.edit({ elements: [words(p.id, 'precious')] });
    await fast.sync();
    const real = Date.now;
    Date.now = () => real() - 3_600_000;
    try {
      const slow = await device(id);
      await slow.sync();
      slow.edit({ remove: slow.state.elements[p.id]! });
      await slow.sync();
      slow.undo();
      await slow.sync();
      assert.deepEqual(texts(slow, p.id), ['precious']);
    } finally {
      Date.now = real;
    }
    await fast.sync();
    assert.deepEqual(texts(fast, p.id), ['precious']);
  });

  it('treats typing in one box as one step', async () => {
    const { id, page: p } = await fresh();
    const a = await device(id);
    const el = words(p.id, '');
    a.edit({ elements: [el] });
    for (const t of ['f', 'fr', 'fro', 'frog']) a.edit({ elements: [retext(a.state.elements[p.id]![0]!, t)], key: `text:${el.id}` });
    assert.equal(a.state.undoable, 2);
    a.undo();
    assert.deepEqual(texts(a, p.id), ['']);
    a.redo();
    assert.deepEqual(texts(a, p.id), ['frog']);
  });

  it('brings back a page with everything on it', async () => {
    const { id, page: p } = await fresh();
    const a = await device(id);
    a.edit({ elements: [words(p.id, 'keep me')] });
    await a.sync();
    a.edit({ removePages: [p.id], pages: [page({ order: 2 })] });
    await a.sync();
    const b = await device(id);
    assert.equal(b.state.pages.some((q) => q.id === p.id), false);
    a.undo();
    await a.sync();
    await b.sync();
    assert.deepEqual(b.state.pages.map((q) => q.id), [p.id]);
    assert.deepEqual(texts(b, p.id), ['keep me']);
  });
});

describe('access', () => {
  it('drops edits that are no longer allowed and shows what is really there', async () => {
    const { id, page: p } = await fresh();
    const ben = await h.signIn('ben@example.com');
    await api.invite(remote(), id, 'ben@example.com', 'editor');
    kv.use('ben');
    const b = await device(id, remote({ token: ben }));
    await api.invite(remote(), id, 'ben@example.com', 'viewer');
    b.edit({ elements: [words(p.id, 'too late')] });
    await b.sync();
    for (let i = 0; i < 100 && texts(b, p.id).length; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(texts(b, p.id), []);
    assert.equal(b.canEdit, false);
    assert.match(b.state.problem!, /only read/);
    await api.removePerson(remote(), id, 'ben@example.com');
    await b.sync();
    assert.equal(b.state.status, 'missing');
  });

  it('explains server errors in plain words', async () => {
    await assert.rejects(api.invite(remote(), 'nope', 'x@example.com', 'viewer'), (e: ApiError) => e.status === 404 && !/undefined|null/.test(e.message));
  });
});
