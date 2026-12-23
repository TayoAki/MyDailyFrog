import { LANGUAGES, type VoiceLine, type VoiceNote } from '@frog/core';
import { Hono } from 'hono';
import { z } from 'zod';
import { signedIn, type AppEnv, type Services } from './context';
import type { Env } from './env';
import { notFound, readJson, Refusal } from './http';
import { addUsage, usedToday } from './limits';
import * as schema from './schemas';

const language = z.enum(LANGUAGES.map((l) => l.code) as [string, ...string[]]);

interface Row {
  id: string;
  notebook_id: string;
  page_id: string;
  user_id: string;
  language: string;
  seconds: number;
  lines: string;
  chunks: number;
  finished: number;
  created_at: number;
}

type StoredLine = VoiceLine & { part: number };

const toNote = (r: Row): VoiceNote => ({
  id: r.id,
  pageId: r.page_id,
  language: r.language,
  seconds: r.seconds,
  lines: (JSON.parse(r.lines) as StoredLine[]).map(({ at, text }) => ({ at, text })),
  finished: Boolean(r.finished),
  createdAt: r.created_at,
});

/** Length in seconds of a PCM WAV file, or null when it is not one. */
export function wavSeconds(b: Uint8Array): number | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  if (b.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let rate = 0;
  for (let at = 12; at + 8 <= b.byteLength; ) {
    const size = v.getUint32(at + 4, true);
    if (tag(at) === 'fmt ') rate = v.getUint32(at + 16, true);
    if (tag(at) === 'data') return rate ? Math.min(size, b.byteLength - at - 8) / rate : null;
    at += 8 + size + (size % 2);
  }
  return null;
}

export class Transcriber {
  constructor(private env: Env) {}

  get ready(): boolean {
    return this.env.transcribe.ready;
  }

  async transcribe(audio: Uint8Array<ArrayBuffer>, language: string, before: string): Promise<string> {
    const { baseUrl, key, model } = this.env.transcribe;
    const form = new FormData();
    form.set('file', new Blob([audio], { type: 'audio/wav' }), 'part.wav');
    form.set('model', model);
    if (language !== 'auto') form.set('language', language);
    if (before) form.set('prompt', before);
    const send = () =>
      fetch(`${baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        body: form,
        signal: AbortSignal.timeout(60_000),
      });
    let res = await send().catch(() => null);
    if (!res || res.status >= 500 || res.status === 429) {
      await new Promise((r) => setTimeout(r, 800));
      res = await send().catch(() => null);
    }
    if (!res) throw new Refusal(502, 'The transcription service could not be reached. The recording will be tried again.', 'voice_failed');
    if (!res.ok) {
      console.error(`Transcription answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
      if (res.status === 401 || res.status === 403) throw new Refusal(503, 'The transcription key was not accepted. The owner of this server needs to check it.', 'voice_key');
      throw new Refusal(502, 'That piece could not be transcribed.', 'voice_failed');
    }
    return z.object({ text: z.string() }).parse(await res.json()).text.replace(/\s+/g, ' ').trim();
  }
}

export function voiceRoutes(s: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  const own = (notebookId: string, id: string, userId: string): Row => {
    const row = s.db.get<Row>('SELECT * FROM voice_notes WHERE id = ? AND notebook_id = ? AND user_id = ?', id, notebookId, userId);
    if (!row) throw notFound('That voice note');
    return row;
  };

  app.get('/notebooks/:id/voice', (c) => {
    const nid = c.req.param('id');
    s.store.need(nid, c.get('caller'), 'viewer');
    const rows = s.db.all<Row>('SELECT * FROM voice_notes WHERE notebook_id = ? ORDER BY created_at DESC LIMIT 200', nid);
    return c.json({ notes: rows.map(toNote).filter((n) => n.lines.length) });
  });

  app.post('/notebooks/:id/voice', async (c) => {
    const { user } = signedIn(c);
    const nid = c.req.param('id');
    s.store.need(nid, c.get('caller'), 'editor');
    if (!s.transcriber.ready) throw new Refusal(503, 'Voice notes are not set up on this server yet. Its owner needs to add a transcription key.', 'no_voice');
    const input = await readJson(c, z.object({ id: schema.id, pageId: schema.id, language }));
    s.db.run(
      `INSERT OR IGNORE INTO voice_notes (id, notebook_id, page_id, user_id, language, seconds, lines, chunks, finished, created_at)
       VALUES (?, ?, ?, ?, ?, 0, '[]', 0, 0, ?)`,
      input.id,
      nid,
      input.pageId,
      user.id,
      input.language,
      Date.now(),
    );
    return c.json({ note: toNote(own(nid, input.id, user.id)) }, 201);
  });

  /** One stretch of speech, cut at a pause. Sending a part again after a lost answer is safe. */
  app.put('/notebooks/:id/voice/:note/parts/:part', async (c) => {
    const { user } = signedIn(c);
    const nid = c.req.param('id');
    s.store.need(nid, c.get('caller'), 'editor');
    const part = z.coerce.number().int().min(0).max(20_000).parse(c.req.param('part'));
    const at = z.coerce.number().min(0).max(86_400).parse(c.req.query('at'));
    // The person may choose another language halfway.
    const spoken = language.optional().parse(c.req.query('language'));
    const row = own(nid, c.req.param('note'), user.id);
    const before = JSON.parse(row.lines) as StoredLine[];
    const done = before.find((l) => l.part === part);
    if (done) return c.json({ line: { at: done.at, text: done.text } });

    const audio = new Uint8Array(await c.req.arrayBuffer());
    const seconds = wavSeconds(audio);
    if (seconds === null || seconds > 60) throw new Refusal(400, 'That recording could not be read.', 'bad_audio');
    if (usedToday(s.db, user.id, 'voice') + seconds > s.env.transcribe.dailyMinutes * 60) {
      throw new Refusal(429, `You have recorded ${s.env.transcribe.dailyMinutes} minutes today. You can record more tomorrow.`, 'daily_limit');
    }
    s.limiter.check(`voice:${user.id}`, 90, 60_000);
    const last = before.filter((l) => l.part < part).at(-1)?.text ?? '';
    const text = await s.transcriber.transcribe(audio, spoken ?? row.language, last.slice(-200));
    addUsage(s.db, user.id, 'voice', seconds);
    const line = text ? { at, text } : null;
    s.db.tx(() => {
      const now = own(nid, row.id, user.id);
      const lines = JSON.parse(now.lines) as StoredLine[];
      if (line && !lines.some((l) => l.part === part)) lines.push({ ...line, part });
      lines.sort((a, b) => a.at - b.at);
      s.db.run('UPDATE voice_notes SET lines = ?, chunks = chunks + 1, seconds = MAX(seconds, ?), language = ? WHERE id = ?', JSON.stringify(lines), at + seconds, spoken ?? row.language, row.id);
    });
    return c.json({ line });
  });

  app.post('/notebooks/:id/voice/:note/finish', async (c) => {
    const { user } = signedIn(c);
    const nid = c.req.param('id');
    const { seconds } = await readJson(c, z.object({ seconds: z.number().min(0).max(86_400) }));
    const row = own(nid, c.req.param('note'), user.id);
    s.db.run('UPDATE voice_notes SET finished = 1, seconds = MAX(seconds, ?) WHERE id = ?', seconds, row.id);
    return c.json({ note: toNote(own(nid, row.id, user.id)) });
  });

  app.delete('/notebooks/:id/voice/:note', (c) => {
    const { user } = signedIn(c);
    const nid = c.req.param('id');
    const { role } = s.store.need(nid, c.get('caller'), 'viewer');
    const row = s.db.get<Row>('SELECT * FROM voice_notes WHERE id = ? AND notebook_id = ?', c.req.param('note'), nid);
    if (!row || (row.user_id !== user.id && role !== 'owner')) throw notFound('That voice note');
    s.db.run('DELETE FROM voice_notes WHERE id = ?', row.id);
    return c.json({ ok: true });
  });

  return app;
}
