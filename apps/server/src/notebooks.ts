import fs from 'node:fs';
import { Readable } from 'node:stream';
import { Hono } from 'hono';
import { z } from 'zod';
import { signedIn, type AppEnv, type Ctx, type Services } from './context';
import { notFound, readJson, Refusal } from './http';
import * as schema from './schemas';

/** Pictures that every renderer can draw, with the bytes each must start with. The app converts others first. */
const FILE_TYPES: Record<string, (b: Uint8Array) => boolean> = {
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/gif': (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46,
  // Only as something to show Pip.
  'application/pdf': (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46,
};

/** The file in a request, after checking that `ownerId` has room for it. */
export async function readFile(c: Ctx, s: Services, ownerId: string): Promise<{ id: string; mime: string; data: Uint8Array }> {
  const id = schema.id.parse(c.req.param('file'));
  const mime = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const check = FILE_TYPES[mime];
  if (!check) throw new Refusal(415, 'Use a PNG, JPEG or GIF picture, or a PDF.', 'bad_type');
  const data = new Uint8Array(await c.req.arrayBuffer());
  if (!check(data)) throw new Refusal(415, 'That file is damaged, or not what its name says.', 'bad_type');
  if (s.store.storageUsed(ownerId) + data.byteLength > s.env.storageMb * 1024 ** 2) throw new Refusal(413, 'This account has used all of its storage.', 'full');
  return { id, mime, data };
}

export function notebookRoutes(s: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/notebooks', (c) => c.json({ notebooks: s.store.shelf(signedIn(c).user) }));

  app.post('/notebooks', async (c) => {
    const { user } = signedIn(c);
    const input = await readJson(
      c,
      z.object({
        id: schema.id,
        title: schema.title,
        cover: schema.cover,
        content: z
          .array(z.object({ page: schema.page, elements: z.array(schema.element).max(2000) }))
          .min(1)
          .max(50),
      }),
    );
    return c.json({ notebook: s.store.createNotebook(user, input) }, 201);
  });

  app.get('/search', (c) => {
    const { user } = signedIn(c);
    const q = (c.req.query('q') ?? '').trim().slice(0, 100);
    return c.json({ results: q.length < 2 ? [] : s.store.search(user, q) });
  });

  app.get('/notebooks/:id', (c) => c.json({ notebook: s.store.describe(c.req.param('id'), c.get('caller')) }));

  app.get('/notebooks/:id/changes', (c) => {
    const since = Number(c.req.query('since') ?? 0);
    return c.json(s.store.changes(c.req.param('id'), c.get('caller'), Number.isInteger(since) ? since : 0));
  });

  /** Push and pull in one trip: send edits, get back everything newer than `since`. */
  app.post('/notebooks/:id/sync', async (c) => {
    const { ops, since } = await readJson(c, z.object({ ops: z.array(schema.op).max(500), since: z.number().int().min(0) }));
    const nid = c.req.param('id');
    const caller = c.get('caller');
    s.store.apply(nid, caller, ops);
    return c.json(s.store.changes(nid, caller, since));
  });

  app.post('/notebooks/:id/duplicate', (c) => c.json({ notebook: s.store.duplicate(c.req.param('id'), signedIn(c)) }, 201));

  app.put('/notebooks/:id/favorite', async (c) => {
    const { on } = await readJson(c, z.object({ on: z.boolean() }));
    s.store.setFavorite(c.req.param('id'), signedIn(c), on);
    return c.json({ ok: true });
  });

  app.put('/notebooks/:id/trash', async (c) => {
    const { on } = await readJson(c, z.object({ on: z.boolean() }));
    s.store.setTrashed(c.req.param('id'), signedIn(c), on);
    return c.json({ ok: true });
  });

  app.delete('/notebooks/:id', (c) => {
    s.store.deleteForever(c.req.param('id'), signedIn(c));
    return c.json({ ok: true });
  });

  // Sharing

  app.get('/notebooks/:id/sharing', (c) => c.json(s.store.sharing(c.req.param('id'), c.get('caller'))));

  app.put('/notebooks/:id/people', async (c) => {
    const caller = signedIn(c);
    const { email, role } = await readJson(c, z.object({ email: schema.email, role: z.enum(['editor', 'viewer']) }));
    s.limiter.check(`invite:${caller.user.id}`, 60, 3_600_000, 'That is a lot of invitations. Try again in an hour.');
    const nid = c.req.param('id');
    const { added, title } = s.store.setMember(nid, caller, email, role);
    const emailed =
      added &&
      (await s.mailer.trySend({
        to: email,
        subject: `${caller.user.name} shared "${title}" with you`,
        lines: [
          `${caller.user.name} (${caller.user.email}) invited you to ${role === 'editor' ? 'edit' : 'read'} the notebook "${title}" in My Daily Frog.`,
          `Sign in with ${email} to open it.`,
        ],
        link: { label: 'Open the notebook', url: `${s.env.publicUrl}/n/${nid}` },
      }));
    const person = s.store.userByEmail(email);
    if (added && person) s.store.notify(person.id, { title: 'A notebook was shared with you', body: `${caller.user.name} shared "${title}".`, notebookId: nid });
    return c.json({ ...s.store.sharing(nid, caller), emailed });
  });

  app.delete('/notebooks/:id/people/:email', (c) => {
    const caller = signedIn(c);
    const target = schema.email.parse(c.req.param('email'));
    s.store.removeMember(c.req.param('id'), caller, target);
    return c.json({ ok: true });
  });

  app.put('/notebooks/:id/link', async (c) => {
    const { access, renew } = await readJson(c, z.object({ access: z.enum(['off', 'view', 'edit']), renew: z.boolean().optional() }));
    return c.json({ link: s.store.setLink(c.req.param('id'), signedIn(c), access, renew) });
  });

  app.get('/links/:token', (c) => {
    s.limiter.check(`link:${c.get('ip')}`, 120, 60_000);
    const token = c.req.param('token');
    const n = s.store.byLink(token);
    return c.json({ notebook: s.store.describe(n.id, { user: c.get('caller').user, link: token }) });
  });

  app.post('/links/:token/join', (c) => c.json({ notebook: s.store.join(c.req.param('token'), signedIn(c).user) }));

  // Files

  app.put('/notebooks/:id/files/:file', async (c) => {
    const n = s.store.need(c.req.param('id'), c.get('caller'), 'editor');
    const { id, mime, data } = await readFile(c, s, n.owner_id);
    s.store.addFile({ notebookId: n.id }, id, mime, data);
    return c.json({ id }, 201);
  });

  // Notifications

  app.get('/notifications', (c) => {
    const { user } = signedIn(c);
    const rows = s.db.all<{ id: string; title: string; body: string; notebook_id: string | null; page_id: string | null; created_at: number; read_at: number | null }>(
      'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
      user.id,
    );
    return c.json({
      notifications: rows.map((r) => ({ id: r.id, title: r.title, body: r.body, notebookId: r.notebook_id, pageId: r.page_id, createdAt: r.created_at, read: r.read_at !== null })),
    });
  });

  app.post('/notifications/read', (c) => {
    s.db.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', Date.now(), signedIn(c).user.id);
    return c.json({ ok: true });
  });

  return app;
}

/**
 * Files are fetched by <img>, audio players and Skia, none of which can send a token.
 * The id itself is the key: 128 random bits, only ever sent to people who can read the notebook.
 */
export function fileRoutes(s: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.get('/files/:id', (c) => {
    const f = s.store.file(c.req.param('id'));
    if (!f) throw notFound('That file');
    const full = s.store.filePath(f.id);
    const size = fs.statSync(full, { throwIfNoEntry: false })?.size;
    if (size === undefined) throw notFound('That file');
    const headers: Record<string, string> = {
      'Content-Type': f.mime,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Accept-Ranges': 'bytes',
    };
    // Audio players ask for pieces of a file, and iOS refuses to play without them.
    const range = c.req.header('range')?.match(/^bytes=(\d*)-(\d*)$/);
    if (range && (range[1] || range[2])) {
      const from = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const to = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (from > to || from >= size) return c.body(null, 416, { 'Content-Range': `bytes */${size}` });
      const body = Readable.toWeb(fs.createReadStream(full, { start: from, end: to })) as ReadableStream;
      return c.body(body, 206, { ...headers, 'Content-Range': `bytes ${from}-${to}/${size}`, 'Content-Length': String(to - from + 1) });
    }
    return c.body(Readable.toWeb(fs.createReadStream(full)) as ReadableStream, 200, { ...headers, 'Content-Length': String(size) });
  });
  return app;
}
