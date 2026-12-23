import { byOrder, newId, nextRun, placeDraft, timingLabel, type Op, type Schedule, type Timing } from '@frog/core';
import { Hono } from 'hono';
import { z } from 'zod';
import { pageContext } from './chat';
import { signedIn, type AppEnv, type Services } from './context';
import { notFound, readJson, Refusal } from './http';
import { addUsage, usedToday } from './limits';
import * as schema from './schemas';

interface Row {
  id: string;
  user_id: string;
  notebook_id: string;
  data: string;
  enabled: number;
  next_run_at: number | null;
  last_run_at: number | null;
  last_error: string | null;
}

interface Data {
  task: string;
  timing: Timing;
  pageId: string | null;
  notify: boolean;
}

const MAX_SCHEDULES = 20;

const toSchedule = (r: Row): Schedule => ({
  id: r.id,
  notebookId: r.notebook_id,
  ...(JSON.parse(r.data) as Data),
  enabled: Boolean(r.enabled),
  nextRunAt: r.next_run_at,
  lastRunAt: r.last_run_at,
  lastError: r.last_error,
});

/** Runs what people asked Pip to do later. */
export class Scheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = new Set<string>();

  constructor(private s: Services) {}

  start(everyMs = 20_000): void {
    this.timer = setInterval(() => void this.tick(), everyMs);
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(now = Date.now()): Promise<void> {
    if (!this.s.pip.ready) return;
    const due = this.s.db.all<Row>('SELECT * FROM schedules WHERE enabled = 1 AND next_run_at <= ? ORDER BY next_run_at LIMIT 4', now);
    await Promise.all(due.filter((r) => !this.running.has(r.id)).map((r) => this.run(r)));
  }

  async run(row: Row): Promise<void> {
    const { db, store, pip, live } = this.s;
    if (this.running.has(row.id)) throw new Refusal(409, 'Pip is already working on this one.', 'running');
    this.running.add(row.id);
    const data = JSON.parse(row.data) as Data;
    const started = Date.now();
    // The next time is set before the work starts, so a crash cannot make the same run repeat forever.
    const next = nextRun(data.timing, started);
    db.run('UPDATE schedules SET next_run_at = ?, enabled = ?, last_run_at = ? WHERE id = ?', next, next === null ? 0 : 1, started, row.id);
    const user = store.user(row.user_id);
    try {
      if (!user) return;
      const caller = { user, link: null };
      const notebook = store.need(row.notebook_id, caller, 'editor');
      if (notebook.trashed_at) throw new Refusal(409, 'The notebook is in the trash.', 'trashed');
      if (usedToday(db, user.id, 'messages') >= this.s.env.ai.dailyMessages) throw new Refusal(429, 'You had no Pip questions left that day.', 'daily_limit');
      addUsage(db, user.id, 'messages', 1);

      const today = new Date(started).toLocaleDateString('en-US', { timeZone: data.timing.timezone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
      const context = await pageContext(this.s, row.notebook_id, data.pageId);
      const reply = await pip.reply('scheduled', [{ role: 'user', content: [...context, { type: 'text', text: `Today is ${today}.\nThe scheduled task: ${data.task}` }] }]);
      if (!reply.draft) throw new Refusal(502, 'Pip did not make a page this time.', 'pip_failed');

      const pages = store.pages(row.notebook_id).sort(byOrder);
      const page = pages.find((p) => p.id === data.pageId) ?? null;
      const placed = placeDraft(
        { ...reply.draft, placement: page ? 'this_page' : 'new_page' },
        { page, elements: page ? store.elements(row.notebook_id, page.id) : [], pages },
        Date.now(),
        () => newId(),
      );
      const ops: Op[] = [
        ...placed.pages.map((p): Op => ({ op: 'page', page: p })),
        ...placed.elements.map((element): Op => ({ op: 'element', element })),
      ];
      store.apply(row.notebook_id, caller, ops);
      db.run('UPDATE schedules SET last_error = NULL WHERE id = ?', row.id);
      if (data.notify) await this.notify(user.id, user.email, { title: reply.draft.title, body: reply.text.slice(0, 240), notebookId: row.notebook_id, pageId: placed.pageId });
    } catch (error) {
      const message = error instanceof Refusal ? error.message : 'Something went wrong.';
      if (!(error instanceof Refusal)) console.error('Schedule failed:', error);
      // Losing access to a notebook ends its schedules. Everything else is tried again next time.
      if (error instanceof Refusal && (error.code === 'not_found' || error.code === 'read_only')) db.run('UPDATE schedules SET enabled = 0 WHERE id = ?', row.id);
      db.run('UPDATE schedules SET last_error = ? WHERE id = ?', message, row.id);
      if (user && data.notify) store.notify(user.id, { title: 'Pip could not finish a scheduled task', body: `${data.task.slice(0, 80)}: ${message}`, notebookId: row.notebook_id });
    } finally {
      this.running.delete(row.id);
      if (user) live.toUser(user.id, { type: 'shelf' });
    }
  }

  private async notify(userId: string, email: string, note: { title: string; body: string; notebookId: string; pageId: string }): Promise<void> {
    this.s.store.notify(userId, note);
    const tokens = this.s.db.all<{ token: string }>('SELECT token FROM push_tokens WHERE user_id = ?', userId).map((t) => t.token);
    if (tokens.length && (await this.push(tokens, note))) return;
    await this.s.mailer.trySend({
      to: email,
      subject: note.title,
      lines: [note.body],
      link: { label: 'Open the page', url: `${this.s.env.publicUrl}/n/${note.notebookId}?page=${note.pageId}` },
    });
  }

  private async push(tokens: string[], note: { title: string; body: string; notebookId: string; pageId: string }): Promise<boolean> {
    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tokens.map((to) => ({ to, title: note.title, body: note.body, data: { notebookId: note.notebookId, pageId: note.pageId } }))),
        signal: AbortSignal.timeout(15_000),
      });
      const { data } = z.object({ data: z.array(z.object({ status: z.string(), details: z.object({ error: z.string().optional() }).optional() })) }).parse(await res.json());
      data.forEach((ticket, i) => {
        if (ticket.details?.error === 'DeviceNotRegistered') this.s.db.run('DELETE FROM push_tokens WHERE token = ?', tokens[i]!);
      });
      return data.some((t) => t.status === 'ok');
    } catch (error) {
      console.error('Push was not sent:', error instanceof Error ? error.message : error);
      return false;
    }
  }
}

export function scheduleRoutes(s: Services, scheduler: Scheduler): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const body = z.object({
    task: z.string().trim().min(3, 'Tell Pip what to do.').max(2000),
    timing: schema.timing,
    pageId: schema.id.nullable(),
    notify: z.boolean(),
  });

  const own = (id: string, userId: string): Row => {
    const row = s.db.get<Row>('SELECT * FROM schedules WHERE id = ? AND user_id = ?', id, userId);
    if (!row) throw notFound('That schedule');
    return row;
  };
  const firstRun = (timing: Timing): number => {
    const next = nextRun(timing);
    if (next === null) throw new Refusal(400, 'That time has already passed. Pick a later one.', 'past');
    return next;
  };

  app.get('/schedules', (c) => {
    const { user } = signedIn(c);
    return c.json({ schedules: s.db.all<Row>('SELECT * FROM schedules WHERE user_id = ? ORDER BY created_at DESC', user.id).map(toSchedule) });
  });

  app.post('/notebooks/:id/schedules', async (c) => {
    const { user } = signedIn(c);
    const nid = c.req.param('id');
    s.store.need(nid, c.get('caller'), 'editor');
    // It runs later, without the link somebody may have come with.
    const role = s.store.role(nid, { user, link: null });
    if (role !== 'owner' && role !== 'editor') throw new Refusal(409, 'Add this notebook to your shelf first, so Pip can still open it later.', 'not_joined');
    if (!s.pip.ready) throw new Refusal(503, 'Pip is not set up on this server yet. Its owner needs to add an AI key.', 'no_pip');
    const data = await readJson(c, body);
    if (s.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schedules WHERE user_id = ? AND enabled = 1', user.id)!.n >= MAX_SCHEDULES) {
      throw new Refusal(409, `You can have ${MAX_SCHEDULES} schedules at a time. Remove one first.`, 'full');
    }
    const id = newId();
    s.db.run(
      'INSERT INTO schedules (id, user_id, notebook_id, data, enabled, next_run_at, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)',
      id,
      user.id,
      nid,
      JSON.stringify(data),
      firstRun(data.timing),
      Date.now(),
    );
    return c.json({ schedule: toSchedule(own(id, user.id)), label: timingLabel(data.timing) }, 201);
  });

  app.put('/schedules/:id', async (c) => {
    const { user } = signedIn(c);
    const row = own(c.req.param('id'), user.id);
    const data = await readJson(c, body);
    s.db.run('UPDATE schedules SET data = ?, enabled = 1, next_run_at = ?, last_error = NULL WHERE id = ?', JSON.stringify(data), firstRun(data.timing), row.id);
    return c.json({ schedule: toSchedule(own(row.id, user.id)) });
  });

  app.put('/schedules/:id/enabled', async (c) => {
    const { user } = signedIn(c);
    const row = own(c.req.param('id'), user.id);
    const { on } = await readJson(c, z.object({ on: z.boolean() }));
    const next = on ? firstRun((JSON.parse(row.data) as Data).timing) : row.next_run_at;
    s.db.run('UPDATE schedules SET enabled = ?, next_run_at = ? WHERE id = ?', on ? 1 : 0, next, row.id);
    return c.json({ schedule: toSchedule(own(row.id, user.id)) });
  });

  /** "Run now" answers straight away. The page arrives through sync like any other change. */
  app.post('/schedules/:id/run', (c) => {
    const { user } = signedIn(c);
    const row = own(c.req.param('id'), user.id);
    s.limiter.check(`run:${user.id}`, 10, 3_600_000, 'That is a lot of runs. Try again in an hour.');
    const enabled = row.enabled;
    void scheduler
      .run(row)
      .then(() => {
        if (!enabled) s.db.run('UPDATE schedules SET enabled = 0 WHERE id = ?', row.id);
      })
      .catch(() => {});
    return c.json({ ok: true }, 202);
  });

  app.delete('/schedules/:id', (c) => {
    const { user } = signedIn(c);
    s.db.run('DELETE FROM schedules WHERE id = ?', own(c.req.param('id'), user.id).id);
    return c.json({ ok: true });
  });

  return app;
}
