import fs from 'node:fs/promises';
import { byOrder, newId, pagePrims, pageName, type ChatEvent, type ChatMessage, type Draft, type DraftBlock, type VoiceLine } from '@frog/core';
import { Hono } from 'hono';
import { stream } from 'hono/streaming';
import { z } from 'zod';
import { signedIn, type AppEnv, type Ctx, type Services } from './context';
import { notFound, readJson, Refusal } from './http';
import { addUsage, usedToday } from './limits';
import type { Content as Part, Turn } from './pip';
import { nowOnServer, nowWords, planDraftWords, plannerWords } from './planner';
import { pageSize, readPicture, toPng } from './render';
import * as schema from './schemas';
import type { FilePlace } from './store';

const HISTORY = 16;
const MAX_WORDS = 60_000;

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}\n[shortened]` : s);

function blockWords(b: DraftBlock): string {
  switch (b.type) {
    case 'bullets':
    case 'checklist':
      return b.items.map((i) => `- ${i}`).join('\n');
    case 'table':
      return [b.columns, ...b.rows].map((r) => r.join(' | ')).join('\n');
    case 'diagram':
      return `(a drawing with these labels: ${b.items.flatMap((i) => (i.shape === 'label' ? [i.text] : [])).join(', ')})`;
    case 'source':
      return `Source: ${b.title} ${b.url}`;
    default:
      return b.text;
  }
}

export const draftWords = (d: Draft): string => `${d.title}\n${d.blocks.map(blockWords).join('\n')}`;

/** What a page looks like to Pip: its words, its voice notes and a picture with the handwriting. */
export async function pageContext(s: Services, notebookId: string, pageId: string | null): Promise<Part[]> {
  const pages = s.store.pages(notebookId).sort(byOrder);
  const title = s.db.get<{ title: string }>('SELECT title FROM notebooks WHERE id = ?', notebookId)?.title ?? '';
  const voice = (id: string) =>
    s.db
      .all<{ lines: string }>('SELECT lines FROM voice_notes WHERE notebook_id = ? AND page_id = ? ORDER BY created_at', notebookId, id)
      .map((v) => (JSON.parse(v.lines) as VoiceLine[]).map((l) => l.text).join(' '))
      .filter(Boolean);

  const index = pages.findIndex((p) => p.id === pageId);
  if (index < 0) {
    let words = '';
    for (const [i, p] of pages.entries()) {
      const heard = voice(p.id).join('\n');
      words += `\n<page number="${i + 1}" title="${pageName(p, i)}">\n${s.store.words(notebookId, p.id)}${heard ? `\n[voice note] ${heard}` : ''}\n</page>`;
      if (words.length > MAX_WORDS) break;
    }
    return [{ type: 'text', text: `The whole notebook "${title}" (${pages.length} pages, typed words only):${cut(words, MAX_WORDS)}` }];
  }

  const page = pages[index]!;
  const elements = s.store.elements(notebookId, page.id);
  const parts: Part[] = [];
  if (elements.length) {
    const png = await toPng(pagePrims(page.template, elements), pageSize(1), {
      load: async (id) => {
        const f = s.store.file(id);
        return f ? readPicture(s.store.filePath(id), f.mime) : null;
      },
    });
    parts.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } });
  }
  const heard = voice(page.id);
  const others = pages.map((p, i) => `${i + 1}. ${pageName(p, i)}`).slice(0, 80).join('\n');
  parts.push({
    type: 'text',
    text:
      `The open page is page ${index + 1} of ${pages.length}, "${pageName(page, index)}", in the notebook "${title}".` +
      `\n<typed_words>\n${cut(s.store.words(notebookId, page.id), MAX_WORDS) || '(nothing typed)'}\n</typed_words>` +
      (heard.length ? `\n<voice_notes>\n${cut(heard.join('\n\n'), MAX_WORDS)}\n</voice_notes>` : '') +
      `\n<pages>\n${others}\n</pages>`,
  });
  return parts;
}

async function attachmentParts(s: Services, place: FilePlace, message: ChatMessage): Promise<Part[]> {
  const parts: Part[] = [];
  for (const a of message.attachments) {
    const f = s.store.fileIn(place, a.id);
    if (!f) continue;
    const data = (await fs.readFile(s.store.filePath(f.id))).toString('base64');
    if (f.mime === 'application/pdf') parts.push({ type: 'document', title: a.name, source: { type: 'base64', media_type: 'application/pdf', data } });
    else parts.push({ type: 'image', source: { type: 'base64', media_type: f.mime as 'image/png', data } });
  }
  return parts;
}

/** What Pip offered with an answer, and what became of it. */
function offerWords(m: ChatMessage): string {
  const about = (where: string, words: string, taken: boolean) => `\n\n[You offered this for ${where}, and they ${taken ? 'added it' : 'have not added it'}:\n${cut(words, 4000)}]`;
  return (m.draft ? about('the page', draftWords(m.draft), m.added) : '') + (m.plan ? about('the planner', planDraftWords(m.plan), m.planned) : '');
}

/** Conversations with Pip: one for each notebook, and one for the planner. */
export function chatRoutes(s: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  /** Without a notebook, a path is about the planner. */
  const at = (path: string) => [`/notebooks/:id${path}`, `/plan${path}`];
  const notebookOf = (c: Ctx): string | null => c.req.param('id') ?? null;

  const messages = (notebookId: string | null, userId: string, limit: number) =>
    s.db
      .all<{ data: string }>('SELECT data FROM messages WHERE user_id = ? AND notebook_id IS ? ORDER BY created_at DESC, rowid DESC LIMIT ?', userId, notebookId, limit)
      .map((r): ChatMessage => ({ plan: null, planned: false, ...JSON.parse(r.data) }))
      .reverse();

  const save = (notebookId: string | null, userId: string, m: ChatMessage) =>
    s.db.run('INSERT INTO messages (id, notebook_id, user_id, data, created_at) VALUES (?, ?, ?, ?, ?)', m.id, notebookId, userId, JSON.stringify(m), m.createdAt);

  app.on('GET', at('/chat'), (c) => {
    const { user } = signedIn(c);
    const nid = notebookOf(c);
    if (nid) s.store.need(nid, c.get('caller'), 'viewer');
    return c.json({ messages: messages(nid, user.id, 100) });
  });

  app.on('DELETE', at('/chat'), (c) => {
    const { user } = signedIn(c);
    const nid = notebookOf(c);
    s.db.run('DELETE FROM messages WHERE user_id = ? AND notebook_id IS ?', user.id, nid);
    if (!nid) s.store.dropPlannerFiles(user);
    return c.json({ ok: true });
  });

  /** Remembers that a draft was put on a page, or a plan in the planner, so Pip knows too. */
  app.on('POST', at('/chat/:message/:what{added|planned}'), (c) => {
    const { user } = signedIn(c);
    const id = c.req.param('message')!;
    const row = s.db.get<{ data: string }>('SELECT data FROM messages WHERE id = ? AND user_id = ? AND notebook_id IS ?', id, user.id, notebookOf(c));
    if (!row) throw notFound('That message');
    s.db.run('UPDATE messages SET data = ? WHERE id = ?', JSON.stringify({ ...JSON.parse(row.data), [c.req.param('what')!]: true }), id);
    return c.json({ ok: true });
  });

  app.on('POST', at('/chat'), async (c) => {
    const { user } = signedIn(c);
    const nid = notebookOf(c);
    if (nid) s.store.need(nid, c.get('caller'), 'viewer');
    const place: FilePlace = nid ? { notebookId: nid } : { userId: user.id };
    const input = await readJson(
      c,
      z.object({
        text: z.string().trim().min(1, 'Ask Pip something first.').max(20_000),
        mode: z.enum(['ask', 'research']),
        pageId: schema.id.nullable(),
        attachments: z.array(z.object({ id: schema.id, name: z.string().trim().min(1).max(200), kind: z.enum(['pdf', 'image']) })).max(5),
        now: schema.localTime.optional(),
      }),
    );
    if (!s.pip.ready) throw new Refusal(503, 'Pip is not set up on this server yet. Its owner needs to add an AI key.', 'no_pip');
    s.limiter.check(`chat:${user.id}`, 12, 60_000, 'That is a lot of questions at once. Give Pip a minute.');
    if (usedToday(s.db, user.id, 'messages') >= s.env.ai.dailyMessages) {
      throw new Refusal(429, `You have asked Pip ${s.env.ai.dailyMessages} things today. Pip is back tomorrow.`, 'daily_limit');
    }

    const question: ChatMessage = {
      id: newId(),
      role: 'user',
      mode: input.mode,
      text: input.text,
      pageId: input.pageId,
      attachments: input.attachments,
      draft: null,
      added: false,
      plan: null,
      planned: false,
      sources: [],
      createdAt: Date.now(),
    };

    // Files from the last few questions are sent again, so that "what about section 2?" still works.
    const past = messages(nid, user.id, HISTORY);
    const withFiles = new Set(past.filter((m) => m.attachments.length).slice(-2).map((m) => m.id));
    const turns: Turn[] = [];
    for (const m of past) {
      const content: Part[] = withFiles.has(m.id) ? await attachmentParts(s, place, m) : [];
      content.push({ type: 'text', text: m.text + offerWords(m) });
      turns.push({ role: m.role === 'user' ? 'user' : 'assistant', content });
    }
    while (turns[0]?.role === 'assistant') turns.shift();

    const now = input.now ?? nowOnServer();
    const task = nid ? input.mode : 'plan';
    const planner = task === 'research' ? { text: nowWords(now), known: [] } : plannerWords(s.planner.items(user), now, nid ? 7 : 28);
    turns.push({
      role: 'user',
      content: [
        ...(await attachmentParts(s, place, question)),
        ...(nid ? await pageContext(s, nid, input.pageId) : []),
        { type: 'text', text: planner.text },
        { type: 'text', text: input.text },
      ],
    });

    c.header('Content-Type', 'application/x-ndjson; charset=utf-8');
    c.header('Cache-Control', 'no-store');
    c.header('X-Accel-Buffering', 'no');
    return stream(c, async (out) => {
      const abort = new AbortController();
      out.onAbort(() => abort.abort());
      const send = (event: ChatEvent) => void out.write(`${JSON.stringify(event)}\n`);
      // Blank lines keep proxies from closing a connection that is quiet while Pip thinks.
      const beat = setInterval(() => void out.write('\n'), 10_000);
      addUsage(s.db, user.id, 'messages', 1);
      send({ type: 'question', message: question });
      send({ type: 'status', status: 'reading' });
      try {
        const reply = await s.pip.reply(task, turns, {
          signal: abort.signal,
          known: planner.known,
          progress: {
            text: (text) => send({ type: 'text', text }),
            restart: () => send({ type: 'restart' }),
            status: (status, detail) => send({ type: 'status', status, detail }),
          },
        });
        const message: ChatMessage = { ...question, id: newId(), role: 'pip', attachments: [], ...reply, createdAt: Date.now() };
        s.db.tx(() => {
          save(nid, user.id, question);
          save(nid, user.id, message);
        });
        send({ type: 'answer', message });
      } catch (error) {
        // A question that was never answered does not count towards the day's total.
        addUsage(s.db, user.id, 'messages', -1);
        if (abort.signal.aborted) return;
        const refusal = error instanceof Refusal ? error : new Refusal(500, 'Something went wrong. Try again.', 'failed');
        if (!(error instanceof Refusal)) console.error('Chat failed:', error);
        send({ type: 'error', code: refusal.code, message: refusal.message });
      } finally {
        clearInterval(beat);
      }
    });
  });

  return app;
}
