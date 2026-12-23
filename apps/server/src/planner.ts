import { addDays, clockLabel, dayLabel, isDone, leftOver, LONG_DAYS, longDay, mergeItems, newId, PLAN_LIMITS, planBetween, planRepeatLabel, someday, weekdayOf, type LocalTime, type PlanChanges, type PlanDraft, type PlanEntry, type PlanItem, type PlanOp } from '@frog/core';
import { Hono } from 'hono';
import { z } from 'zod';
import { signedIn, type AppEnv, type Services } from './context';
import type { Db } from './db';
import { readJson, Refusal } from './http';
import type { Live } from './live';
import { readFile } from './notebooks';
import * as schema from './schemas';
import type { User } from './store';

interface Row {
  id: string;
  data: string | null;
  updated_at: number;
}

const LISTED = 200;

/** Everything somebody has planned. Unlike notebooks, a planner belongs to one person and cannot be shared. */
export class Planner {
  constructor(
    private db: Db,
    private live: Live,
  ) {}

  private head(userId: string): { rev: number; notebookId: string } {
    const row = this.db.get<{ plan_rev: number; plan_notebook: string | null }>('SELECT plan_rev, plan_notebook FROM users WHERE id = ?', userId)!;
    if (row.plan_notebook) return { rev: row.plan_rev, notebookId: row.plan_notebook };
    const notebookId = newId();
    this.db.run('UPDATE users SET plan_notebook = ? WHERE id = ?', notebookId, userId);
    return { rev: row.plan_rev, notebookId };
  }

  items(user: User): PlanItem[] {
    return this.db.all<{ data: string }>('SELECT data FROM plan_items WHERE user_id = ? AND data IS NOT NULL', user.id).map((r) => JSON.parse(r.data) as PlanItem);
  }

  /** What is newer than `since`, and the things in `also`. */
  changes(user: User, since: number, also: string[] = []): PlanChanges {
    const { rev, notebookId } = this.head(user.id);
    const full = since <= 0 || since > rev;
    const rows = this.db.all<Row>(
      'SELECT id, data, updated_at FROM plan_items WHERE user_id = ? AND (rev > ? OR id IN (SELECT value FROM json_each(?)))',
      user.id,
      full ? 0 : since,
      JSON.stringify(also),
    );
    return {
      rev,
      full,
      notebookId,
      items: rows.flatMap((r) => (r.data === null ? [] : [JSON.parse(r.data) as PlanItem])),
      deleted: full ? [] : rows.flatMap((r) => (r.data === null ? [r.id] : [])),
    };
  }

  /**
   * Takes over what a device sends. The newest change to a thing wins, and ticks of all devices count.
   * Returns the ids of things that are not the way the device sees them, so that it can be told.
   */
  apply(user: User, ops: PlanOp[]): string[] {
    const now = Date.now();
    const rev = this.head(user.id).rev + 1;
    const different = new Set<string>();
    let changed = false;
    this.db.tx(() => {
      let room = PLAN_LIMITS.items - this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM plan_items WHERE user_id = ? AND data IS NOT NULL', user.id)!.n;
      const put = (id: string, data: string | null, at: number) => {
        changed = true;
        this.db.run('INSERT INTO plan_items (user_id, id, data, updated_at, rev) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, rev = excluded.rev', user.id, id, data, at, rev);
      };
      for (const op of ops) {
        const id = op.op === 'item' ? op.item.id : op.id;
        const known = this.db.get<Row>('SELECT id, data, updated_at FROM plan_items WHERE user_id = ? AND id = ?', user.id, id);
        if (op.op === 'item.delete') {
          const at = Math.min(op.at, now);
          if (known?.data && known.updated_at <= at) {
            put(id, null, at);
            room++;
          } else if (known?.data) different.add(id);
          continue;
        }
        // A device with a fast clock must not win forever.
        const item: PlanItem = {
          ...op.item,
          updatedAt: Math.min(op.item.updatedAt, now),
          ticks: Object.fromEntries(Object.entries(op.item.ticks).map(([day, at]) => [day, Math.sign(at) * Math.min(Math.abs(at), now)])),
        };
        if (known && known.data === null && known.updated_at >= item.updatedAt) {
          different.add(id);
          continue;
        }
        if (!known?.data && room-- <= 0) throw new Refusal(409, `Your planner holds ${PLAN_LIMITS.items.toLocaleString('en-US')} things. Delete some old ones before you add more.`, 'full');
        const next = known?.data ? mergeItems(JSON.parse(known.data) as PlanItem, item) : item;
        const data = JSON.stringify(next);
        if (data !== known?.data) put(id, data, next.updatedAt);
        if (data !== JSON.stringify(op.item)) different.add(id);
      }
      if (changed) this.db.run('UPDATE users SET plan_rev = ? WHERE id = ?', rev, user.id);
    });
    if (changed) this.live.toUser(user.id, { type: 'plan', rev });
    return [...different];
  }
}

const clock24 = (minute: number): string => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** For an app that does not say what its clock shows. */
export function nowOnServer(): LocalTime {
  const now = new Date();
  return { day: now.toISOString().slice(0, 10), minute: now.getUTCHours() * 60 + now.getUTCMinutes(), timezone: 'UTC' };
}

export const nowWords = (now: LocalTime): string => `It is ${longDay(now.day, now.day)}, ${now.day}, ${clockLabel(now.minute)} (${now.timezone}).`;

/**
 * What Pip gets to see of a planner: the next days, what was left from before and what is meant for someday.
 * Things that Pip may move have a number, which is shorter than an id and cannot be mistyped.
 */
export function plannerWords(items: PlanItem[], now: LocalTime, days: number): { text: string; known: PlanItem[] } {
  const known: PlanItem[] = [];
  const lines: string[] = [];
  const line = ({ item, done }: PlanEntry) => {
    const number = item.repeat || done ? '-' : `${known.push(item)}.`;
    const time = item.minute === null ? '' : `${clock24(item.minute)}${item.length ? `-${clock24((item.minute + item.length) % 1440)}` : ''} `;
    const about = [
      item.frog ? 'the frog of the day' : item.check ? 'to do' : 'event',
      item.repeat && item.date ? planRepeatLabel(item.repeat, item.date, now.day).toLowerCase() : '',
      item.minute === null && item.length ? `takes ${item.length} minutes` : '',
      done ? 'done' : '',
    ].filter(Boolean);
    lines.push(`${number} ${time}${item.title.replace(/\s+/g, ' ')} (${about.join(', ')})${item.note ? ` [${item.note.replace(/\s+/g, ' ').slice(0, 120)}]` : ''}`);
  };
  const section = (title: string, entries: PlanEntry[]) => {
    if (!entries.length || lines.length > LISTED) return;
    lines.push(`${title}:`);
    entries.forEach(line);
  };
  section('Left from before', leftOver(items, now.day).slice(-30));
  const plan = planBetween(items, now.day, addDays(now.day, days - 1));
  for (const day of [...plan.keys()].sort()) {
    const { frog, timed, todos } = plan.get(day)!;
    const name = dayLabel(day, now.day);
    section(`${day}, ${/^To/.test(name) ? `${name.toLowerCase()}, ` : ''}${LONG_DAYS[weekdayOf(day)]}`, [...(frog && !timed.includes(frog) ? [frog] : []), ...timed, ...todos]);
  }
  section('Someday', someday(items).filter((e) => !isDone(e.item, null)).slice(0, 30));
  return { text: `${nowWords(now)}\n<planner next_days="${days}">\n${lines.join('\n') || '(nothing planned)'}\n</planner>`, known };
}

/** What Pip offered earlier, for the next question. */
export const planDraftWords = (plan: PlanDraft): string =>
  [
    plan.title,
    ...plan.items.map((i) => {
      const about = [i.frog ? 'frog' : i.check ? 'to do' : 'event', i.length ? `${i.length} minutes` : '', i.repeat && i.date ? planRepeatLabel(i.repeat, i.date, i.date).toLowerCase() : ''].filter(Boolean);
      return `- ${i.date ?? 'someday'}${i.minute === null ? '' : ` ${clock24(i.minute)}`} ${i.title} (${about.join(', ')})`;
    }),
  ].join('\n');

export function plannerRoutes(s: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/plan/changes', (c) => {
    const since = Number(c.req.query('since') ?? 0);
    return c.json(s.planner.changes(signedIn(c).user, Number.isInteger(since) ? since : 0));
  });

  /** Push and pull in one trip, like notebooks. */
  app.post('/plan/sync', async (c) => {
    const { user } = signedIn(c);
    const { ops, since } = await readJson(c, z.object({ ops: z.array(schema.planOp).max(500), since: z.number().int().min(0) }));
    const different = s.planner.apply(user, ops);
    return c.json(s.planner.changes(user, since, different));
  });

  /** A timetable or a syllabus, to show Pip. */
  app.put('/plan/files/:file', async (c) => {
    const { user } = signedIn(c);
    const { id, mime, data } = await readFile(c, s, user.id);
    s.store.addFile({ userId: user.id }, id, mime, data);
    return c.json({ id }, 201);
  });

  return app;
}
