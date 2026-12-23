/**
 * Stands in for the AI services while testing, so that nothing costs money or changes from run to run.
 * It speaks the same protocols as the real ones: streamed Claude messages and OpenAI-style transcription.
 *
 *   node e2e/stand-in.mjs 8790
 *   PIP_PROVIDER=anthropic ANTHROPIC_API_KEY=test PIP_BASE_URL=http://localhost:8790 TRANSCRIBE_BASE_URL=http://localhost:8790 npm run server
 */
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const OPENSTAX = 'https://openstax.org/books/biology-2e/pages/8-2-the-light-dependent-reactions-of-photosynthesis';
const OPENSTAX_TITLE = '8.2 The Light-Dependent Reactions of Photosynthesis - Biology 2e | OpenStax';
const search = (query) => ({ type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query } });
const found = (...pages) => ({ type: 'web_search_tool_result', tool_use_id: 'srv_1', content: pages.map(([url, title]) => ({ type: 'web_search_result', url, title, encrypted_content: 'x', page_age: null })) });
const cite = (url, title) => ({ type: 'web_search_result_location', url, title, cited_text: 'Water is split.', encrypted_index: 'x' });
const say = (text, citations) => ({ type: 'text', text, ...(citations ? { citations } : {}) });
const propose = (input) => ({ type: 'tool_use', id: 'tool_1', name: 'propose_page', input });
const plan = (input) => ({ type: 'tool_use', id: 'tool_2', name: 'propose_plan', input });

const LEAF = {
  type: 'diagram',
  width: 690,
  height: 330,
  items: [
    { shape: 'path', d: 'M180 170 C230 40 420 20 520 150 C430 290 260 300 180 170 Z', fill: '#dff0b8', stroke: '#245740', width: 4 },
    { shape: 'path', d: 'M180 170 C290 150 400 145 520 150', stroke: '#245740', width: 3 },
    { shape: 'path', d: 'M270 160 C290 120 310 100 340 82 M350 154 C372 118 395 98 425 88 M290 160 C315 195 340 220 370 240', stroke: '#8fc65a', width: 3 },
    { shape: 'arrow', x1: 90, y1: 80, x2: 205, y2: 135, stroke: '#61756c' },
    { shape: 'arrow', x1: 500, y1: 190, x2: 600, y2: 255, stroke: '#61756c' },
    { shape: 'label', x: 10, y: 60, text: 'Carbon dioxide enters' },
    { shape: 'label', x: 520, y: 300, text: 'Oxygen leaves' },
  ],
};

/** Answers about the planner. The words before the question say what day it is, and give a number to what can move. */
function planner(question, about) {
  const today = about.match(/It is [^\n]*?(\d{4}-\d{2}-\d{2})/)?.[1] ?? '2026-01-01';
  const day = (after) => new Date(Date.parse(`${today}T12:00:00Z`) + after * 86_400_000).toISOString().slice(0, 10);
  if (/did not finish/i.test(question)) {
    const old = about.match(/Left from before:\n((?:\d+\. .*\n)+)/)?.[1] ?? '';
    const items = [...old.matchAll(/^(\d+)\. (.+?) \((?:the frog|to do)/gm)].map(([, number, title], i) => ({ number: Number(number), title, date: day(i + 1), kind: 'todo' }));
    if (!items.length) return [[say('Nothing is left from before. Well done.')], 'end_turn'];
    return [[plan({ message: 'I spread what was left over the next days.', title: 'Fresh starts', items })], 'tool_use'];
  }
  return [
    [
      plan({
        message: 'Your biology exam is in a week. Here is a little for each day, with the hardest part first.',
        title: 'Study plan for biology',
        items: [
          { title: 'Read chapter 8', date: day(1), kind: 'todo', minutes: 45, frog: true },
          { title: 'Draw the Calvin cycle from memory', date: day(2), time: '16:00', minutes: 50, kind: 'todo' },
          { title: 'Go over flash cards', date: day(1), kind: 'todo', repeat: { every: 'day', until: day(6) }, note: 'Ten minutes are enough.' },
          { title: 'Take a practice test', date: day(5), kind: 'todo', minutes: 90, frog: true },
          { title: 'Biology exam', date: day(7), time: '09:00', minutes: 120, kind: 'event', note: 'Room 204' },
        ],
      }),
    ],
    'tool_use',
  ];
}

/** Picks an answer by the words of the question. */
function script(body) {
  const system = body.system.map((s) => s.text).join('\n');
  const question = body.messages.at(-1).content.at(-1).text ?? '';
  if (/A SCHEDULED TASK/.test(system)) {
    return [
      [
        search('new studies photosynthesis'),
        found([OPENSTAX, OPENSTAX_TITLE]),
        propose({ message: 'I found one good read about the light reactions.', title: 'Photosynthesis this week', placement: 'new_page', blocks: [{ type: 'bullets', items: ['Water is split by light.', 'The oxygen we breathe comes from that water.'] }, { type: 'source', title: 'The Light-Dependent Reactions', publisher: 'OpenStax', url: OPENSTAX }] }),
      ],
      'tool_use',
    ];
  }
  const can = (name) => body.tools.some((t) => t.name === name);
  const about = body.messages.at(-1).content.map((c) => c.text ?? '').join('\n');
  if (/fail/i.test(question)) return 500;
  if (/slow/i.test(question)) return [[say('One step at a time. '.repeat(60))], 'end_turn'];
  if (can('propose_plan') && !can('propose_page')) {
    if (/^(?:hi|hello|thanks)/i.test(question)) return [[say('Tell me what is coming up, and I will make a plan for it.')], 'end_turn'];
    return planner(question, about);
  }
  if (can('propose_plan') && /exam|deadline|when to study|week of studying/i.test(question)) return planner(question, about);
  if (!can('propose_page')) {
    return [
      [
        search('where does the oxygen in photosynthesis come from'),
        found([OPENSTAX, OPENSTAX_TITLE]),
        say('During the light reactions, plants split water molecules. This releases oxygen and supplies electrons for photosynthesis.', [cite(OPENSTAX, OPENSTAX_TITLE)]),
      ],
      'end_turn',
    ];
  }
  if (/lecture into study notes/i.test(question)) {
    return [
      [
        propose({
          message: 'I drafted a leaf diagram and marked where carbon dioxide enters and oxygen leaves.\n\nAdd a question for review?',
          title: 'Leaf',
          placement: 'this_page',
          blocks: [{ type: 'question', text: 'Why does a plant need light if it gets water from the soil?' }],
        }),
      ],
      'tool_use',
    ];
  }
  if (/draw|diagram/i.test(question)) {
    return [[propose({ message: 'Here is a leaf with the two gases marked.', title: 'What a leaf breathes', placement: 'this_page', blocks: [LEAF] })], 'tool_use'];
  }
  if (/notes|plan|list/i.test(question)) {
    return [
      [
        propose({
          message: 'I turned this into a page of notes with a small quiz at the end.',
          title: 'Photosynthesis in short',
          placement: 'new_page',
          blocks: [
            { type: 'text', text: 'Plants turn light, water and carbon dioxide into sugar and oxygen.' },
            { type: 'heading', text: 'The two stages' },
            { type: 'table', columns: ['Stage', 'Where', 'Makes'], rows: [['Light reactions', 'Thylakoid', 'ATP, NADPH, oxygen'], ['Calvin cycle', 'Stroma', 'Sugar']] },
            LEAF,
            { type: 'bullets', items: ['Chlorophyll takes in blue and red light.', 'The oxygen comes from water.'] },
            { type: 'sticky', text: 'Light first, sugar second!' },
            { type: 'checklist', items: ['Read chapter 8', 'Draw the Calvin cycle'] },
            { type: 'question', text: 'Where in the cell do the light reactions happen?' },
          ],
        }),
      ],
      'tool_use',
    ];
  }
  return [[say('Leaves take in carbon dioxide and let oxygen out. Light gives them the energy to do it.')], 'end_turn'];
}

async function stream(res, content, stop, pace) {
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  for (const [index, block] of content.entries()) {
    const { text, citations, input, ...rest } = block;
    if (text !== undefined) {
      send('content_block_start', { index, content_block: { ...rest, text: '' } });
      for (const part of text.match(/.{1,9}/gs)) {
        send('content_block_delta', { index, delta: { type: 'text_delta', text: part } });
        await wait(pace);
      }
      for (const citation of citations ?? []) send('content_block_delta', { index, delta: { type: 'citations_delta', citation } });
    } else if (input) {
      send('content_block_start', { index, content_block: { ...rest, input: {} } });
      for (const part of JSON.stringify(input).match(/.{1,24}/gs)) {
        send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: part } });
        await wait(pace);
      }
    } else {
      await wait(pace * 20);
      send('content_block_start', { index, content_block: block });
    }
    send('content_block_stop', { index });
    if (res.destroyed) return;
  }
  send('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 9 } });
  send('message_stop', {});
  res.end();
}

const LECTURE = ['Chlorophyll absorbs light, especially in the blue and red parts of the spectrum.', 'Most leaves look green because they reflect green light.', 'The light reactions happen in the thylakoid membranes.'];

export function startStandIn(port = 0, { pace = 12 } = {}) {
  let heard = 0;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (req.url.startsWith('/v1/messages')) {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      const answer = script(body);
      if (typeof answer === 'number') {
        res.writeHead(answer, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'Asked to fail.' } }));
      }
      return stream(res, ...answer, pace);
    }
    if (req.url.endsWith('/audio/transcriptions')) {
      await wait(150);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ text: LECTURE[heard++ % LECTURE.length] }));
    }
    res.writeHead(404).end();
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { url } = await startStandIn(Number(process.argv[2] ?? 8790));
  console.log(`Standing in for the AI services at ${url}`);
}
