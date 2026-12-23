import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import { newId } from '@frog/core';
import { boot, fake, page, type Harness } from '../../server/test/helpers';
import { api, type Remote } from '../src/data/api';
import { Notebook } from '../src/data/notebook';
import { allNotes, Voice } from '../src/data/voice';
import { spoken } from './fakes/files';
import { mic } from './fakes/microphone';

let h: Harness;
let ear: Awaited<ReturnType<typeof fake>>;
let token: string;
let offline = false;
/** The server does not take new notebooks, for example because it is being restarted. */
let busy = false;
/** What the transcription service answers, in turn. A number is an error. */
let answers: (string | number)[] = [];
const languages: string[] = [];
const online = globalThis.fetch;

before(async () => {
  ear = await fake((_, body, res) => {
    languages.push(/name="language"\r\n\r\n(\w+)/.exec(body.toString('latin1'))?.[1] ?? 'auto');
    const answer = answers.shift() ?? 'Something about frogs.';
    if (typeof answer === 'number') return void res.writeHead(answer).end('{}');
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text: answer }));
  });
  h = await boot({ SIGNUPS: 'open', TRANSCRIBE_BASE_URL: ear.url });
  token = await h.signIn('ana@example.com');
  globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
    const url = String(args[0]);
    if (offline && url.startsWith(h.url)) return Promise.reject(new TypeError('Failed to fetch'));
    return busy && url === `${h.url}/api/notebooks` ? Promise.resolve(new Response('{}', { status: 503 })) : online(...args);
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = online;
  ear.close();
  await h.close();
});
const open: { close(): void | Promise<void> }[] = [];
afterEach(async () => {
  offline = false;
  answers = [];
  await Promise.all(open.splice(0).map((x) => x.close()));
});

const until = async (what: string, test: () => boolean) => {
  const end = Date.now() + 6000;
  while (!test()) {
    if (Date.now() > end) assert.fail(`Waited for: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};

async function fresh(): Promise<{ voice: Voice; notebook: Notebook; pageId: string; again: () => Promise<Voice> }> {
  const remote: Remote = { base: h.url, token };
  const p = page();
  const { id } = await api.create(remote, { id: newId(), title: 'Ponds', cover: { art: 'petals', turn: 0 }, content: [{ page: p, elements: [] }] });
  const notebook = new Notebook(id, remote);
  await notebook.open();
  const make = () => {
    const v = new Voice(notebook);
    open.push(v);
    return v;
  };
  open.push(notebook);
  return {
    voice: make(),
    notebook,
    pageId: p.id,
    // The same notebook after the app was started again.
    again: async () => {
      const v = make();
      await v.refresh();
      return v;
    },
  };
}

const say = (seconds = 3) => {
  mic.hear(seconds);
  mic.hear(1.5, 0);
};

describe('voice notes', () => {
  it('writes down a recording while it goes on, and keeps it afterwards', async () => {
    const { voice, pageId, notebook } = await fresh();
    answers = ['Chlorophyll absorbs light.', 'Most leaves look green.', 'The end.'];
    await voice.refresh();
    voice.setLanguage('en');
    await voice.record(pageId);
    assert.equal(voice.state.mic, 'on');
    mic.hear(1, 0);
    say();
    await until('the first line', () => voice.state.kept[0]?.lines.length === 1);
    say();
    await until('the second line', () => voice.state.kept[0]?.lines.length === 2);
    assert.equal(voice.state.seconds, 10);
    assert.equal(allNotes(voice.state).length, 0);
    mic.hear(2);
    const id = await voice.finish();
    assert.equal(mic.open, false);
    await until('the note', () => voice.state.notes?.length === 1 && voice.state.kept.length === 0);
    const [note] = await api.voiceNotes(notebook.remote, notebook.id);
    assert.deepEqual([note!.id, note!.finished, note!.pageId, note!.language], [id, true, pageId, 'en']);
    assert.deepEqual(note!.lines.map((l) => l.text), ['Chlorophyll absorbs light.', 'Most leaves look green.', 'The end.']);
    assert.ok(Math.abs(note!.lines[1]!.at - 5.2) < 0.4, `${note!.lines[1]!.at}`);
    assert.ok(note!.seconds >= 11.9);
    assert.deepEqual(languages.splice(0), ['en', 'en', 'en']);
    assert.deepEqual(spoken(), []);
  });

  it('lets go of the microphone during a pause, and goes on with the same recording', async () => {
    const { voice, pageId } = await fresh();
    await voice.record(pageId);
    mic.hear(2);
    voice.pause();
    assert.deepEqual([mic.open, voice.state.mic], [false, 'off']);
    await until('what was said before the pause', () => voice.state.kept[0]?.lines.length === 1);
    mic.hear(50);
    voice.setLanguage('bg');
    await voice.record(pageId);
    say(2);
    await until('what was said after it', () => voice.state.kept[0]?.lines.length === 2);
    assert.equal(voice.state.kept.length, 1);
    assert.ok(voice.state.seconds <= 6);
    // It starts with the language of last time.
    assert.deepEqual(languages.splice(0), ['en', 'bg']);
    mic.lose('Unplugged.');
    assert.deepEqual([voice.state.mic, voice.state.trouble], ['off', 'Unplugged.']);
  });

  it('keeps what is said without a connection, also when the app is closed', async () => {
    const { voice, pageId, again } = await fresh();
    await voice.refresh();
    offline = true;
    await voice.record(pageId);
    say();
    say();
    await until('two stored pieces', () => voice.state.kept[0]?.parts.length === 2);
    assert.equal(spoken().length, 2);
    await until('a word about the connection', () => /No connection/.test(voice.state.stuck ?? ''));
    voice.close();

    offline = false;
    answers = ['One.', 'Two.'];
    const later = await again();
    assert.equal(allNotes(later.state).length, 1);
    await until('the note', () => later.state.kept.length === 0);
    assert.deepEqual(allNotes(later.state)[0]!.lines.map((l) => l.text), ['One.', 'Two.']);
    assert.deepEqual(spoken(), []);
  });

  it('keeps a recording in a new notebook until the server has the notebook', async () => {
    const p = page();
    const notebook = new Notebook(newId(), { base: h.url, token });
    const voice = new Voice(notebook);
    open.push(voice, notebook);
    busy = true;
    await notebook.begin({ id: notebook.id, title: 'New', cover: { art: 'petals', turn: 0 }, content: [{ page: p, elements: [] }] }, { id: 'me', name: 'Ana' });
    await voice.record(p.id);
    say();
    await until('the first try', () => voice.state.kept[0]?.parts.length === 1 && notebook.state.saving === 'stuck');
    await voice.finish();
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(voice.state.kept.length, 1);
    busy = false;
    answers = ['Hello.'];
    await until('the note', () => voice.state.kept.length === 0);
    assert.deepEqual(voice.state.notes?.map((n) => n.lines.map((l) => l.text)), [['Hello.']]);
  });

  it('says so when nothing was heard, and leaves nothing behind', async () => {
    const { voice, pageId, notebook } = await fresh();
    await voice.record(pageId);
    mic.hear(4, 0);
    assert.equal(await voice.finish(), null);
    assert.deepEqual([voice.state.kept, await api.voiceNotes(notebook.remote, notebook.id)], [[], []]);
  });

  it('tells why it cannot record', async () => {
    const { voice, pageId } = await fresh();
    mic.allowed = false;
    await voice.record(pageId);
    mic.allowed = true;
    assert.deepEqual([voice.state.mic, voice.state.take, voice.state.trouble], ['off', null, 'Allow the microphone.']);
  });

  it('stops at the limit of the day and keeps the rest for later', async () => {
    const { voice, pageId, again } = await fresh();
    h.services.db.run('DELETE FROM usage');
    const user = h.services.db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', 'ana@example.com')!.id;
    await voice.record(pageId);
    say();
    await until('the first line', () => voice.state.kept[0]?.lines.length === 1);
    h.services.db.run('UPDATE usage SET amount = 1e6 WHERE user_id = ?', user);
    say();
    await until('the end of the recording', () => voice.state.mic === 'off');
    assert.match(voice.state.stuck ?? '', /tomorrow/);
    await voice.finish();
    assert.equal(allNotes(voice.state)[0]!.waiting, 1);
    voice.close();
    h.services.db.run('DELETE FROM usage');
    const later = await again();
    await until('the rest', () => later.state.kept.length === 0);
    assert.equal(allNotes(later.state)[0]!.lines.length, 2);
  });

  it('tries again when the service stumbles', async () => {
    const { voice, pageId } = await fresh();
    answers = [500, 500, 'At last.'];
    await voice.record(pageId);
    say();
    await until('the line', () => voice.state.kept[0]?.lines[0]?.text === 'At last.');
  });

  it('deletes notes here and on the server', async () => {
    const { voice, pageId, notebook } = await fresh();
    await voice.record(pageId);
    say();
    const id = await voice.finish();
    await until('the note', () => voice.state.notes?.length === 1);
    await voice.remove(id!);
    assert.deepEqual([allNotes(voice.state), await api.voiceNotes(notebook.remote, notebook.id)], [[], []]);
  });
});
