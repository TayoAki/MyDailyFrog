import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { defaultCover, newId, type Changes, type Id, type NotebookSummary, type PlanChanges, type TextElement } from '@frog/core';
import { boot, fake, page, words, type Harness } from '../../server/test/helpers';
import { connectOwn, createNotebook, disconnectOwn, duplicate, openNotebook, refreshShelf, release, sendRest, setFavorite, setTrashed, startLibrary, useLibrary, withNotebook } from '../src/data/library';
import { Notebook } from '../src/data/notebook';
import { addToPlan, usePlanner } from '../src/data/planner';
import { voiceOf } from '../src/data/voice';
import * as kv from './fakes/kv';
import { mic } from './fakes/microphone';
import { lineCount, lose, move, online, regain } from './fakes/netinfo';
import { remote, sendTo, tell, useSession } from './fakes/session';

/** Without a connection, the next try comes after 2 seconds, and later ones take longer. Nothing here may wait for that. */
const SOON = 1200;

async function until<T>(ask: () => T | Promise<T>, what: string, ms = SOON): Promise<NonNullable<Awaited<T>>> {
  const end = Date.now() + ms;
  for (;;) {
    const answer = await ask();
    if (answer) return answer;
    if (Date.now() > end) assert.fail(`waited ${ms} ms for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let h: Harness;
/** Somebody's own server. */
let home: Harness;
let ear: Awaited<ReturnType<typeof fake>>;
let token: string;
const every = globalThis.setInterval;
before(async () => {
  kv.use('phone');
  ear = await fake((_, __, res) => void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text: 'Something about frogs.' })));
  h = await boot({ SIGNUPS: 'open', TRANSCRIBE_BASE_URL: ear.url });
  home = await boot({ SIGNUPS: 'open' });
  // The app asks now and then for as long as it runs. The tests must not wait for that.
  globalThis.setInterval = ((...args: Parameters<typeof every>) => every(...args).unref()) as typeof every;
  await startLibrary();
});
after(async () => {
  globalThis.setInterval = every;
  ear.close();
  await Promise.all([h.close(), home.close()]);
});

let people = 0;
beforeEach(async () => {
  token = await h.signIn(`library${people++}@example.com`);
  kv.use(newId());
  sendTo('cloud', { base: h.url, token });
  useSession.setState({ phase: 'in', token, user: { id: 'me', name: 'Ana' } });
  await tell('in');
  await until(() => useLibrary.getState().loaded, 'the shelf', 5000);
});
afterEach(async () => {
  regain();
  await tell('out');
  useSession.setState({ own: null });
});

// What the server knows. Another device would show the same.
const shelf = async () => (await h.call('GET', '/api/notebooks', { token })).body.notebooks as NotebookSummary[];
const title = async (id: Id) => (await shelf()).find((n) => n.id === id)?.title;
const lines = async (id: Id) => ((await h.call('GET', `/api/notebooks/${id}/changes?since=0`, { token })).body as Changes).elements.map((el) => (el as TextElement).text).sort().join();
const plans = async () => ((await h.call('GET', '/api/plan/changes?since=0', { token })).body as PlanChanges).items.map((i) => i.title).join();

interface Made {
  id: Id;
  pageId: Id;
  write: (text: string) => (n: Notebook) => void;
}
async function make(title: string): Promise<Made> {
  const p = page();
  const { id } = await createNotebook({ title, cover: defaultCover(0), content: [{ page: p, elements: [] }] });
  release(id);
  return { id, pageId: p.id, write: (text) => (n) => n.edit({ elements: [words(p.id, text)] }) };
}
/** A notebook that was made on this phone and closed again. */
async function plants(): Promise<Made> {
  const made = await make('Plants');
  await until(async () => (await title(made.id)) === 'Plants', 'the new notebook', 5000);
  await pause(50);
  return made;
}
/** The same on a server of one's own. */
async function atHome(): Promise<Made & { own: { base: string; token: string; email: string }; there: () => Promise<string> }> {
  const email = `own${people++}@example.com`;
  const own = { base: home.url, token: await home.signIn(email), email };
  await connectOwn(own);
  const made = await make('At home');
  const get = async (path: string) => (await home.call('GET', path, { token: own.token })).body;
  await until(async () => ((await get('/api/notebooks')).notebooks as NotebookSummary[]).some((n) => n.id === made.id), 'the notebook', 5000);
  await pause(50);
  return { ...made, own, there: async () => ((await get(`/api/notebooks/${made.id}/changes?since=0`)) as Changes).elements.map((el) => (el as TextElement).text).sort().join() };
}

describe('a notebook that somebody has left', () => {
  it('has its new name everywhere, also when it was open on this phone before', async () => {
    const { id } = await plants();
    await withNotebook(id, (n) => n.setDetails({ title: 'Botany' }));
    await until(async () => (await title(id)) === 'Botany', 'the new name');
  });

  it('sends what was written while the last line was on its way', async () => {
    const { id, write } = await plants();
    const n = await openNotebook(id);
    write('One')(n);
    void n.sync();
    await pause(0);
    write('Two')(n);
    release(id);
    await until(async () => (await lines(id)) === 'One,Two', 'both lines');
  });

  it('is sent as soon as the connection is back, without being opened again', async () => {
    const { id, write } = await plants();
    lose();
    await withNotebook(id, write('In the tunnel'));
    await pause(100);
    regain();
    await until(async () => (await lines(id)) === 'In the tunnel', 'the line');
  });

  it('is sent when it is opened again, although nobody said that the server is back', async () => {
    const { id, write } = await plants();
    lose();
    await withNotebook(id, write('One'));
    await pause(100);
    regain(true);
    await openNotebook(id);
    await until(async () => (await lines(id)) === 'One', 'the line');
    release(id);
  });

  it('has everything in it when it comes back from the trash', async () => {
    const { id, write } = await plants();
    const n = await openNotebook(id);
    write('One')(n);
    void n.sync();
    await pause(0);
    write('Two')(n);
    release(id);
    await setTrashed(id, true);
    assert.equal(await lines(id), 'One,Two');

    // It is thrown away on another device while something was written here without a connection.
    await setTrashed(id, false);
    lose();
    await withNotebook(id, write('Three'));
    await pause(50);
    await online(`${h.url}/api/notebooks/${id}/trash`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{"on":true}' });
    regain();
    await pause(300);
    await setTrashed(id, false);
    await until(async () => (await lines(id)) === 'One,Three,Two', 'the last line');
  });

  it('keeps its new name on the shelf until the server has heard of it', async () => {
    const { id } = await plants();
    lose();
    await withNotebook(id, (n) => n.setDetails({ title: 'Botany' }));
    await pause(100);
    const seen = new Set<string>();
    const stop = useLibrary.subscribe(({ items }) => seen.add(items.find((n) => n.id === id)?.title ?? 'gone'));
    regain();
    await until(async () => (await title(id)) === 'Botany', 'the new name');
    await refreshShelf();
    stop();
    assert.deepEqual([...seen], ['Botany']);
  });

  it('can be starred before the server has heard of it', async () => {
    let fail = () => {};
    lose(new Promise((resolve) => (fail = resolve)));
    const { id } = await make('Plants');
    await pause(50);
    regain(true);
    const starred = setFavorite(id, true);
    fail();
    await starred;
    assert.equal((await shelf()).find((n) => n.id === id)?.favorite, true);
  });

  it('is copied with everything in it', async () => {
    const { id, write } = await plants();
    const n = await openNotebook(id);
    write('One')(n);
    void n.sync();
    await pause(0);
    write('Two')(n);
    await duplicate(id);
    release(id);
    const copy = (await shelf()).find((other) => other.id !== id && other.title.startsWith('Plants'))!;
    assert.equal(await lines(copy.id), 'One,Two');
  });
});

describe('when the connection is back', () => {
  it('sends at once, although a try from before fails only then', async () => {
    const { id, write } = await plants();
    let fail = () => {};
    lose(new Promise((resolve) => (fail = resolve)));
    const n = await openNotebook(id);
    write('In the tunnel')(n);
    void n.sync();
    addToPlan({ title: 'Buy a ticket' }, null);
    await pause(500);
    regain();
    await pause(50);
    fail();
    await until(async () => (await lines(id)) === 'In the tunnel', 'the line');
    await until(async () => (await plans()) === 'Buy a ticket', 'the plan');
    release(id);
  });

  it('does not wait for a try from before that never gets an answer', async () => {
    const { id, write } = await plants();
    lose(new Promise(() => {}));
    const n = await openNotebook(id);
    write('In the tunnel')(n);
    void n.sync();
    addToPlan({ title: 'Buy a ticket' }, null);
    void refreshShelf();
    await pause(500);
    regain();
    await until(async () => (await lines(id)) === 'In the tunnel', 'the line');
    await until(async () => (await plans()) === 'Buy a ticket', 'the plan');
    await until(() => !useLibrary.getState().offline, 'the shelf to know');
    release(id);
  });

  it('writes down what was said in the meantime', async () => {
    const { id, pageId } = await plants();
    const n = await openNotebook(id);
    lose();
    const voice = voiceOf(n);
    await voice.record(pageId);
    mic.hear(3);
    mic.hear(1.5, 0);
    await voice.finish();
    release(id);
    await until(() => voice.state.stuck, 'the second try', 5000);
    regain();
    await until(() => !voice.state.kept.length, 'the note');
    assert.deepEqual(voice.state.notes?.map((note) => note.lines.map((l) => l.text)), [['Something about frogs.']]);
  });

  it('hears about changes again after somebody left the Wi-Fi', async () => {
    const { id } = await plants();
    await pause(100);
    move();
    await pause(200);
    const { rev } = (await shelf()).find((n) => n.id === id)!;
    await h.call('POST', `/api/notebooks/${id}/sync`, { token, json: { ops: [{ op: 'notebook', title: 'Botany', cover: defaultCover(0), at: Date.now() }], since: rev } });
    await until(() => useLibrary.getState().items.find((n) => n.id === id)?.title === 'Botany', 'the new name');
  });

  it('has one line for live updates, however often the network changed', async () => {
    await pause(100);
    move();
    move();
    lose();
    regain();
    move();
    await pause(300);
    assert.equal(lineCount(), 1);
  });

  it('no longer says that somebody is offline, although a try from before fails only then', async () => {
    let fail = () => {};
    lose(new Promise((resolve) => (fail = resolve)));
    void refreshShelf();
    await pause(50);
    regain();
    await pause(200);
    fail();
    await pause(50);
    await until(() => !useLibrary.getState().offline, 'the shelf to know');
  });
});

describe('when the connection is gone', () => {
  const offline = () => [useLibrary, usePlanner].map((store) => store.getState().offline).join();

  it('says so right away on the shelf and in the planner, and no longer when it is back', async () => {
    lose();
    await until(() => offline() === 'true,true', 'the word that this phone is offline');
    regain();
    await until(() => offline() === 'false,false', 'the word that it is not anymore');
  });
});

describe('before something is taken off this phone', () => {
  it('sends what the server does not know yet', async () => {
    const { id, write } = await plants();
    const n = await openNotebook(id);
    write('One')(n);
    void n.sync();
    await pause(0);
    write('Two')(n);
    addToPlan({ title: 'Buy a ticket' }, null);
    assert.deepEqual(await sendRest(), { notebooks: 0, planner: false });
    assert.deepEqual([await lines(id), await plans()], ['One,Two', 'Buy a ticket']);
    release(id);
  });

  it('says what could not be sent, and does not wait forever', async (t) => {
    const { id, write } = await plants();
    lose(new Promise(() => {}));
    await withNotebook(id, write('In the tunnel'));
    addToPlan({ title: 'Buy a ticket' }, null);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const rest = sendRest();
    // It looks at what is stored first.
    for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(4000);
    assert.deepEqual(await rest, { notebooks: 1, planner: true });
    t.mock.timers.reset();
    assert.deepEqual(await sendRest('own'), { notebooks: 0, planner: false });
  });

  it('also counts what another tab could not send', async () => {
    const { id, write } = await plants();
    lose();
    const tab = new Notebook(id, remote('cloud'));
    await tab.open();
    write('From the other tab')(tab);
    await tab.close();
    assert.deepEqual(await sendRest(), { notebooks: 1, planner: false });
    regain();
    assert.deepEqual(await sendRest(), { notebooks: 0, planner: false });
    assert.equal(await lines(id), 'From the other tab');
  });

  it('keeps nothing of a server that was disconnected, not even what still waits for the connection', async () => {
    const { id, write } = await atHome();
    lose();
    await withNotebook(id, write('Too late'));
    await pause(300);
    assert.deepEqual(await sendRest('own'), { notebooks: 1, planner: false });
    await disconnectOwn();
    regain();
    await pause(400);
    assert.deepEqual(await kv.keys(`nb/${id}/`), []);
    assert.deepEqual(useLibrary.getState().items.filter((n) => n.place === 'own'), []);
  });

  it('does not bring back the notebooks of a server that was disconnected a moment ago', async () => {
    const { id } = await atHome();
    const asked = refreshShelf();
    await disconnectOwn();
    await asked;
    await pause(100);
    assert.equal(useLibrary.getState().items.some((n) => n.id === id), false);
  });

  it('keeps nothing of a server when another one takes its place', async () => {
    const { id, own, write } = await atHome();
    lose();
    await withNotebook(id, write('Too late'));
    await pause(300);
    regain(true);
    const email = `own${people++}@example.com`;
    await connectOwn({ ...own, token: await home.signIn(email), email });
    await pause(400);
    assert.deepEqual(await kv.keys(`nb/${id}/`), []);
    assert.equal(useLibrary.getState().items.some((n) => n.id === id), false);
  });

  it('sends what waited because an access token had ended, as soon as there is a new one', async () => {
    const { id, own, write, there } = await atHome();
    const next = await home.signIn(own.email);
    await home.call('POST', '/api/auth/signout', { token: own.token });
    await withNotebook(id, write('One'));
    await pause(1000);
    await connectOwn({ ...own, token: next });
    own.token = next;
    await until(async () => (await there()) === 'One', 'the line');
  });
});
