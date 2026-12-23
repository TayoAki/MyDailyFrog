import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { Changes, ChatMessage, Schedule } from '@frog/core';
import { nameSource } from '../src/pip';
import { wavSeconds } from '../src/voice';
import { boot, events, fake, newNotebook, PNG, streamAnswer, wav, type Harness } from './helpers';

type Answer = [content: Parameters<typeof streamAnswer>[1], stop: string] | number;
let h: Harness;
let claude: Awaited<ReturnType<typeof fake>>;
let ears: Awaited<ReturnType<typeof fake>>;
let token: string;
let nb: Awaited<ReturnType<typeof newNotebook>>;
let script: Answer[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let asked: any[] = [];
let heard: string[] = [];

const found = (url: string, title: string) => ({ type: 'web_search_tool_result', tool_use_id: 'srv_1', content: [{ type: 'web_search_result', url, title, encrypted_content: 'x', page_age: null }] });
const search = { type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query: 'frog skin breathing' } };
const draft = (over: object = {}) => ({
  type: 'tool_use',
  id: 'tool_1',
  name: 'propose_page',
  input: { message: 'I made a short note about skin.', title: 'Frog skin', placement: 'new_page', blocks: [{ type: 'text', text: 'Frogs drink through their skin.' }], ...over },
});

before(async () => {
  claude = await fake((req, body, res) => {
    if (!req.url?.startsWith('/v1/messages')) return void res.writeHead(404).end();
    asked.push(JSON.parse(String(body)));
    const next = script.shift() ?? [[{ type: 'text', text: 'Ribbit.' }], 'end_turn'];
    if (typeof next === 'number') return void res.writeHead(next, { 'Content-Type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'x', message: 'no' } }));
    streamAnswer(res, ...next);
  });
  ears = await fake((_req, body, res) => {
    heard.push(body.toString('latin1'));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ text: ' Chlorophyll   captures light. ' }));
  });
  h = await boot({ PIP_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test', PIP_BASE_URL: claude.url, TRANSCRIBE_BASE_URL: ears.url, AI_DAILY_MESSAGES: '9', VOICE_DAILY_MINUTES: '1' });
});
after(async () => {
  await h.close();
  claude.close();
  ears.close();
});
let person = 0;
beforeEach(async () => {
  script = [];
  asked = [];
  heard = [];
  token = await h.signIn(`pip${person++}@example.com`);
  nb = await newNotebook(h, token);
});

const ask = async (text: string, over: object = {}) => {
  const res = await h.call('POST', `/api/notebooks/${nb.id}/chat`, { token, json: { text, mode: 'ask', pageId: nb.page.id, attachments: [], ...over } });
  return res.status === 200 ? events(res.body) : [{ type: 'error' as const, ...res.body.error }];
};
const answer = (list: ReturnType<typeof events>): ChatMessage => {
  const last = list.at(-1)!;
  assert.equal(last.type, 'answer', JSON.stringify(last));
  return (last as { message: ChatMessage }).message;
};

describe('asking Pip', () => {
  it('sends the page, its picture and safe settings', async () => {
    const list = await ask('What is this about?');
    assert.equal(answer(list).text, 'Ribbit.');
    const [body] = asked;
    assert.equal(body.model, 'claude-opus-5-6');
    assert.equal(body.fallbacks, 'default');
    assert.equal(body.output_config.effort, 'medium');
    assert.equal(body.thinking, undefined);
    assert.equal(body.tool_choice, undefined);
    const content = body.messages.at(-1).content;
    assert.equal(content[0].source.media_type, 'image/png');
    assert.match(content[1].text, /Frogs breathe through their skin/);
    assert.equal(content.at(-1).text, 'What is this about?');
  });

  it('streams the message of a draft before the draft is finished', async () => {
    script = [[[draft()], 'tool_use']];
    const list = await ask('Make a note');
    assert.equal(list.filter((e) => e.type === 'text').map((e) => (e as { text: string }).text).join(''), 'I made a short note about skin.');
    const m = answer(list);
    assert.equal(m.text, 'I made a short note about skin.');
    assert.equal(m.draft!.title, 'Frog skin');
    await h.call('POST', `/api/notebooks/${nb.id}/chat/${m.id}/added`, { token });

    await ask('And another?');
    const history = asked.at(-1).messages;
    assert.deepEqual(history.map((t: { role: string }) => t.role), ['user', 'assistant', 'user']);
    assert.match(history[1].content[0].text, /they added it:\nFrog skin\nFrogs drink through their skin/);
  });

  it('asks again when a draft is broken, and clears what was shown', async () => {
    script = [[[draft({ blocks: [{ type: 'hologram' }] })], 'tool_use'], [[draft()], 'tool_use']];
    const list = await ask('Make a note');
    assert.ok(list.some((e) => e.type === 'restart'));
    assert.equal(answer(list).draft!.blocks.length, 1);
    assert.equal(asked[1].messages.at(-1).content[0].is_error, true);
  });

  it('never uses a draft that was cut short', async () => {
    script = [[[{ type: 'text', text: 'Let me draw that.' }, draft()], 'max_tokens']];
    assert.equal(answer(await ask('Draw')).draft, null);
  });

  it('lists only sources that were really found', async () => {
    script = [
      [
        [
          search,
          found('https://openstax.org/books/biology-2e/8-2', '8.2 Light - Biology 2e | OpenStax'),
          draft({ blocks: [{ type: 'text', text: 'Oxygen comes from water.' }, { type: 'source', title: 'Light', url: 'https://openstax.org/books/biology-2e/8-2' }, { type: 'source', title: 'Fake', url: 'https://made-up.example/' }] }),
        ],
        'tool_use',
      ],
    ];
    const list = await ask('With a source please');
    assert.ok(list.some((e) => e.type === 'status' && e.detail === 'frog skin breathing'));
    const m = answer(list);
    assert.deepEqual(m.sources, [{ url: 'https://openstax.org/books/biology-2e/8-2', site: 'OpenStax', title: '8.2 Light - Biology 2e' }]);
    assert.equal(m.draft!.blocks.length, 2);
  });

  it('continues a paused search and collects citations', async () => {
    const url = 'https://www.nature.com/articles/x';
    const cite = { type: 'web_search_result_location', url, title: 'Skin', cited_text: 'x', encrypted_index: 'x' };
    script = [
      [[search, found(url, 'Skin')], 'pause_turn'],
      [[{ type: 'text', text: 'They drink through it.', citations: [cite] }], 'end_turn'],
    ];
    const m = answer(await ask('Find a source', { mode: 'research' }));
    assert.equal(asked[1].messages.at(-1).role, 'assistant');
    assert.ok(!asked[0].tools.some((t: { name: string }) => t.name === 'propose_page'));
    assert.deepEqual(m.sources, [{ url, site: 'nature.com', title: 'Skin' }]);
  });

  it('says what went wrong in plain words, without counting the question', async () => {
    script = [[[], 'refusal']];
    assert.equal(((await ask('x')).at(-1) as { code: string }).code, 'pip_declined');
    script = [401];
    assert.equal(((await ask('x')).at(-1) as { code: string }).code, 'pip_key');
    assert.equal((await h.call('GET', '/api/me', { token })).body.usage.messagesToday, 0);
    assert.equal((await h.call('GET', `/api/notebooks/${nb.id}/chat`, { token })).body.messages.length, 0);
  });

  it('stops at the daily limit', async () => {
    for (let i = 0; i < 9; i++) answer(await ask('again'));
    assert.equal(((await ask('one more')).at(-1) as { code: string }).code, 'daily_limit');
  });

  it('reads files that were added, also in the next question', async () => {
    const id = 'lecture-file-1' + person;
    await h.call('PUT', `/api/notebooks/${nb.id}/files/${id}`, { token, body: '%PDF-1.4 frog', type: 'application/pdf' });
    await ask('Summarise', { attachments: [{ id, name: 'Botany 03.pdf', kind: 'pdf' }] });
    assert.equal(asked[0].messages[0].content[0].title, 'Botany 03.pdf');
    await ask('And section 2?');
    assert.equal(asked[1].messages[0].content[0].type, 'document');
    // A file from another notebook is ignored.
    const other = await newNotebook(h, token);
    await h.call('PUT', `/api/notebooks/${other.id}/files/elsewhere${person}`, { token, body: PNG, type: 'image/png' });
    await ask('Peek', { attachments: [{ id: `elsewhere${person}`, name: 'x', kind: 'image' }] });
    assert.ok(!asked[2].messages.at(-1).content.some((p: { type: string; source?: { data: string } }) => p.source?.data === PNG.toString('base64')));
  });

  it('names sites the way people do', () => {
    assert.deepEqual(nameSource('https://en.wikipedia.org/wiki/Frog', 'Frog - Wikipedia'), { url: 'https://en.wikipedia.org/wiki/Frog', site: 'Wikipedia', title: 'Frog' });
    assert.equal(nameSource('https://x.edu/a', 'Skin - and how it works').title, 'Skin - and how it works');
    assert.equal(nameSource('https://www.x.edu/a', null).title, 'x.edu');
  });
});

describe('scheduled work', () => {
  it('needs the notebook on the shelf, so Pip can still open it later', async () => {
    const friend = await h.signIn('friend@example.com');
    const { token: link } = (await h.call('PUT', `/api/notebooks/${nb.id}/link`, { token, json: { access: 'edit' } })).body.link;
    const plan = () => h.call('POST', `/api/notebooks/${nb.id}/schedules`, { token: friend, link, json: { task: 'Find frog news', timing: { repeat: 'daily', weekday: 1, monthday: 1, minute: 540, timezone: 'UTC' }, pageId: null, notify: false } });
    const early = await plan();
    assert.deepEqual([early.status, early.body.error.code], [409, 'not_joined']);
    assert.equal((await h.call('POST', `/api/links/${link}/join`, { token: friend })).status, 200);
    const { body } = await plan();
    assert.equal(body.schedule.task, 'Find frog news');
    await h.call('DELETE', `/api/schedules/${body.schedule.id}`, { token: friend });
  });

  const timing = { repeat: 'daily', weekday: 1, monthday: 1, minute: 540, timezone: 'Europe/Sofia' };
  const add = async (over: object = {}): Promise<Schedule> => (await h.call('POST', `/api/notebooks/${nb.id}/schedules`, { token, json: { task: 'Find frog news', timing, pageId: null, notify: true, ...over } })).body.schedule;
  const row = (id: string) => h.services.db.get('SELECT * FROM schedules WHERE id = ?', id) as Parameters<typeof h.scheduler.run>[0];
  const mine = async (id: string) => ((await h.call('GET', '/api/schedules', { token })).body.schedules as Schedule[]).find((s) => s.id === id)!;

  it('adds a page, tells the person and plans the next run', async () => {
    const s = await add();
    assert.ok(s.nextRunAt! > Date.now());
    script = [[[draft()], 'tool_use']];
    h.services.db.run('UPDATE schedules SET next_run_at = 1 WHERE id = ?', s.id);
    await h.scheduler.tick();
    const after = await mine(s.id);
    assert.equal(after.lastError, null);
    assert.ok(after.nextRunAt! > Date.now());
    const all = (await h.call('GET', `/api/notebooks/${nb.id}/changes`, { token })).body as Changes;
    const made = all.pages.find((p) => p.title === 'Frog skin')!;
    assert.ok(all.elements.some((e) => e.pageId === made.id && e.type === 'text' && e.text === 'Frogs drink through their skin.'));
    const { notifications } = (await h.call('GET', '/api/notifications', { token })).body;
    assert.deepEqual([notifications[0].title, notifications[0].pageId, notifications[0].read], ['Frog skin', made.id, false]);
  });

  it('reports a failed run and tries again next time', async () => {
    const s = await add();
    script = [[[], 'refusal']];
    await h.scheduler.run(row(s.id));
    const after = await mine(s.id);
    assert.match(after.lastError!, /cannot help/);
    assert.equal(after.enabled, true);
  });

  it('runs a one-time task once', async () => {
    const date = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const s = await add({ timing: { ...timing, repeat: 'once', date } });
    script = [[[draft()], 'tool_use']];
    h.services.db.run('UPDATE schedules SET data = json_set(data, ?, ?), next_run_at = 1 WHERE id = ?', '$.timing.date', '2020-01-01', s.id);
    await h.scheduler.tick();
    assert.equal((await mine(s.id)).enabled, false);
    const past = await h.call('POST', `/api/notebooks/${nb.id}/schedules`, { token, json: { task: 'Too late', timing: { ...timing, repeat: 'once', date: '2020-01-01' }, pageId: null, notify: false } });
    assert.equal(past.body.error.code, 'past');
  });
});

describe('voice notes', () => {
  const start = async (id: string, language = 'auto') => h.call('POST', `/api/notebooks/${nb.id}/voice`, { token, json: { id, pageId: nb.page.id, language } });
  const send = (id: string, part: number, at: number, seconds: number) => h.call('PUT', `/api/notebooks/${nb.id}/voice/${id}/parts/${part}?at=${at}`, { token, body: wav(seconds), type: 'audio/wav' });

  it('measures recordings itself', () => {
    assert.equal(wavSeconds(wav(2.5)), 2.5);
    assert.equal(wavSeconds(new Uint8Array(100)), null);
  });

  it('writes down each part once, in the order it was said', async () => {
    const id = `voice-note-${person}`;
    await start(id, 'bg');
    await send(id, 1, 9, 3);
    await send(id, 0, 2, 3);
    assert.equal((await send(id, 0, 2, 3)).body.line.text, 'Chlorophyll captures light.');
    assert.equal(heard.length, 2);
    assert.match(heard[0]!, /name="language"\r\n\r\nbg/);
    const { note } = (await h.call('POST', `/api/notebooks/${nb.id}/voice/${id}/finish`, { token, json: { seconds: 12 } })).body;
    assert.deepEqual(note.lines.map((l: { at: number }) => l.at), [2, 9]);
    assert.equal(note.finished, true);
    await ask('Turn my recording into notes');
    assert.match(asked[0].messages[0].content[1].text, /<voice_notes>\nChlorophyll captures light\. Chlorophyll/);
  });

  it('stops at the daily limit', async () => {
    const id = `long-note-${person}`;
    await start(id);
    assert.equal((await send(id, 0, 0, 40)).status, 200);
    assert.equal((await send(id, 1, 40, 40)).body.error.code, 'daily_limit');
  });
});
