import { mergeItems, type Id, type PlanChanges, type PlanItem, type PlanOp } from '@frog/core';
import { keys, load, save } from '@/lib/kv';
import { api, ApiError, type Remote } from './api';

interface Meta {
  rev: number;
  notebookId: Id | null;
  /** What was changed here and not sent yet. The number tells apart a change that was sent from one made in the meantime. */
  dirty: [Id, number][];
}

const MAX_OPS = 400;
/** A device that could not store something, for example because it is full, is asked again after this long. */
const RETRY_DISK = 5000;

/** Things are stored in groups, so that a tick does not write the plans of years again. */
const groupOf = (item: PlanItem): string => (item.date === null ? 'someday' : item.repeat ? 'repeats' : item.date.slice(0, 7));

function same(a: PlanItem, b: PlanItem): boolean {
  const days = Object.keys(a.ticks);
  return a.updatedAt === b.updatedAt && days.length === Object.keys(b.ticks).length && days.every((day) => a.ticks[day] === b.ticks[day]);
}

/**
 * The planner of one server on this device. It works like a notebook: every change counts and is stored here first,
 * and is sent afterwards. What is sent is always the latest version of a thing.
 */
export class PlanBook {
  /** Never changed in place, so that whoever shows them notices. */
  items: ReadonlyMap<Id, PlanItem> = new Map();
  /** There is something to show, from this device or from the server. */
  loaded = false;
  saving: 'saved' | 'saving' | 'offline' | 'stuck' = 'saved';
  problem: string | null = null;
  /** The server is older than the planner. */
  missing = false;
  /** Where the pages for single days are. */
  notebookId: Id | null = null;

  private rev = 0;
  private opening: Promise<void> = Promise.resolve();
  private dirty = new Map<Id, number>();
  private deleted = new Map<Id, number>();
  private clock = 0;

  private touched = new Set<string>();
  private diskTimer: ReturnType<typeof setTimeout> | null = null;
  private diskWork: Promise<void> = Promise.resolve();

  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private syncAt = 0;
  private syncing: Promise<void> | null = null;
  private failures = 0;
  private batch = MAX_OPS;
  private closed = false;

  constructor(
    /** Where this device keeps it, such as "plan/cloud/". */
    readonly key: string,
    readonly remote: Remote,
    private onChange: () => void = () => {},
  ) {}

  /** Something has not reached the server yet. */
  get unsent(): boolean {
    return this.dirty.size > 0;
  }

  /** Reads what this device has. The server is not asked before that. */
  open(): Promise<void> {
    return (this.opening = this.read().catch((error) => console.warn('Could not read the planner on this device:', error)));
  }

  private async read(): Promise<void> {
    const names = await keys(`${this.key}g/`);
    const [meta, ...lists] = await Promise.all([load<Meta>(`${this.key}meta`), ...names.map((name) => load<PlanItem[]>(name))]);
    if (!meta) return;
    this.rev = meta.rev;
    this.notebookId = meta.notebookId;
    // Something may have been planned in the meantime.
    this.dirty = new Map([...meta.dirty, ...this.dirty]);
    this.items = new Map([...lists.flatMap((list) => (list ?? []).map((item) => [item.id, item] as const)), ...this.items]);
    this.loaded = true;
    this.saving = this.unsent ? 'saving' : 'saved';
    this.onChange();
  }

  /** Always later than anything seen or done here, also on a device with a slow clock. */
  private stamp(known = 0): number {
    this.clock = Math.max(Date.now(), this.clock + 1, known + 1);
    return this.clock;
  }

  private touch(...items: (PlanItem | undefined)[]): void {
    for (const item of items) if (item) this.touched.add(groupOf(item));
  }

  /** Adds or changes things, and takes out others. */
  put(next: Iterable<PlanItem>, gone: Iterable<Id> = []): void {
    const items = new Map(this.items);
    for (const item of next) {
      const deletedAt = this.deleted.get(item.id) ?? 0;
      const value = item.updatedAt > deletedAt ? item : { ...item, updatedAt: deletedAt + 1 };
      this.touch(items.get(item.id), value);
      items.set(item.id, value);
      this.dirty.set(item.id, this.stamp());
    }
    for (const id of gone) {
      const item = items.get(id);
      if (!item) continue;
      this.touch(item);
      items.delete(id);
      const at = this.stamp(item.updatedAt);
      this.deleted.set(id, at);
      this.dirty.set(id, at);
    }
    this.items = items;
    this.loaded = true;
    if (this.saving !== 'offline') this.saving = 'saving';
    this.onChange();
    this.touchDisk();
    this.schedule(400);
  }

  // Storing

  private touchDisk(): void {
    // Somebody may have signed out while an answer was on its way. Nothing is stored after that.
    if (!this.closed) this.diskTimer ??= setTimeout(() => void this.writeDisk(), 200);
  }

  /** Stores what has changed. */
  writeDisk(): Promise<void> {
    if (!this.diskTimer) return this.diskWork;
    clearTimeout(this.diskTimer);
    this.diskTimer = null;
    const groups = new Map([...this.touched].map((group): [string, PlanItem[]] => [group, []]));
    this.touched.clear();
    if (groups.size) for (const item of this.items.values()) groups.get(groupOf(item))?.push(item);
    const meta: Meta = { rev: this.rev, notebookId: this.notebookId, dirty: [...this.dirty] };
    const out = { [`${this.key}meta`]: meta, ...Object.fromEntries([...groups].map(([group, list]) => [`${this.key}g/${group}`, list])) };
    // Without waiting for the last time to be done, because there may be no later. The storage keeps the order.
    this.diskWork = Promise.all([this.diskWork, save(out)]).then(
      () => {},
      (error) => {
        console.warn('Could not store the planner on this device:', error);
        for (const group of groups.keys()) this.touched.add(group);
        if (!this.closed) this.diskTimer ??= setTimeout(() => void this.writeDisk(), RETRY_DISK);
      },
    );
    return this.diskWork;
  }

  // Sync

  /** Asks the server after so long, or earlier if that was the plan. */
  private schedule(ms: number): void {
    const at = Date.now() + ms;
    if (this.closed || (this.syncTimer && this.syncAt <= at)) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncAt = at;
    this.syncTimer = setTimeout(() => void this.sync(), ms);
  }

  /** The server has something newer than this device. */
  poke(rev: number): void {
    if (rev > this.rev) void (this.syncing ?? Promise.resolve()).then(() => (rev > this.rev ? this.sync() : undefined));
  }

  /** The connection may be back. What is on its way could still fail, or bring what was there before. */
  async askAgain(): Promise<void> {
    await this.syncing;
    this.failures = 0;
    await this.sync();
  }

  /** Makes sure that the server knows the last change. What is on its way may have left before it. Resolves when done, also when it failed. */
  async send(): Promise<void> {
    if (!this.unsent) return;
    await this.syncing;
    if (this.unsent) await this.sync();
  }

  /** Sends and fetches everything, or waits for the request that is on its way. Resolves when done, also when it failed. */
  sync(): Promise<void> {
    if (this.closed) return Promise.resolve();
    this.syncing ??= this.run().finally(() => {
      this.syncing = null;
      // Changes made while the last request was on its way.
      if (this.unsent && this.saving === 'saving') this.schedule(200);
    });
    return this.syncing;
  }

  private async run(): Promise<void> {
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = null;
    await this.opening;
    try {
      let more = true;
      while (more && !this.closed) {
        const { ops, sent } = this.nextOps();
        more = this.dirty.size > sent.size;
        let changes: PlanChanges;
        try {
          changes = ops.length ? await api.syncPlan(this.remote, ops, this.rev) : await api.planChanges(this.remote, this.rev);
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 400 || !ops.length) throw error;
          // One change the server will never take must not hold back all the others.
          if (ops.length > 1) this.batch = Math.ceil(ops.length / 2);
          else {
            console.warn('Left out a change the server refused:', error.message);
            this.clear(sent);
          }
          more = true;
          continue;
        }
        this.batch = MAX_OPS;
        this.clear(sent);
        this.take(changes);
      }
      this.failures = 0;
      this.missing = false;
      this.problem = null;
      this.saving = this.unsent ? 'saving' : 'saved';
      this.onChange();
    } catch (error) {
      this.fail(error);
    }
  }

  private nextOps(): { ops: PlanOp[]; sent: Map<Id, number> } {
    // What was deleted makes room for what is new.
    const sent = new Map([...this.dirty].sort(([a], [b]) => Number(this.items.has(a)) - Number(this.items.has(b))).slice(0, this.batch));
    const ops = [...sent].map(([id, at]): PlanOp => {
      const item = this.items.get(id);
      return item ? { op: 'item', item } : { op: 'item.delete', id, at };
    });
    return { ops, sent };
  }

  /**
   * Stores and sends everything at once, because the app goes to the background. With `last`, the tab is being closed:
   * nobody will hear the answer, so all of it still counts as not sent, and is sent again the next time.
   */
  leave(last: boolean): void {
    void this.writeDisk();
    if (!this.unsent) return;
    if (last) void api.syncPlan(this.remote, this.nextOps().ops, this.rev, true).catch(() => {});
    else void this.send();
  }

  private clear(sent: Map<Id, number>): void {
    for (const [id, at] of sent) if (this.dirty.get(id) === at) this.dirty.delete(id);
  }

  /** Takes over what the server has. A thing that was changed here in the meantime keeps the newer words and all ticks. */
  private take(changes: PlanChanges): void {
    const items = new Map(this.items);
    const arrived = new Set<Id>();
    let changed = !this.loaded;
    for (const item of changes.items) {
      arrived.add(item.id);
      const here = items.get(item.id);
      const waiting = this.dirty.has(item.id);
      if (waiting && !here) continue;
      const next = waiting ? mergeItems(item, here!) : item;
      // Our own change coming back is not a change, so nothing is drawn again.
      if (here && same(here, next)) continue;
      this.touch(here, next);
      items.set(item.id, next);
      changed = true;
    }
    for (const id of changes.full ? [...items.keys()].filter((known) => !arrived.has(known)) : changes.deleted) {
      if (this.dirty.has(id) || !items.has(id)) continue;
      this.touch(items.get(id));
      items.delete(id);
      changed = true;
    }
    if (changed) this.items = items;
    this.rev = changes.rev;
    this.notebookId = changes.notebookId;
    this.loaded = true;
    this.touchDisk();
  }

  private fail(error: unknown): void {
    const problem = error instanceof ApiError ? error : new ApiError('Something went wrong. Your plans are kept on this device.', 500, 'failed');
    if (!(error instanceof ApiError)) console.error(error);
    const offline = problem.offline || problem.status === 401;
    this.missing = problem.status === 404;
    // There is nothing to wait for.
    if (this.missing) this.loaded = true;
    this.saving = offline ? 'offline' : this.missing && !this.unsent ? 'saved' : 'stuck';
    this.problem = this.saving !== 'stuck' ? null : this.missing ? 'This server does not know the planner yet. Update it, and your plans are sent.' : problem.message;
    this.onChange();
    if (problem.status !== 401) this.schedule(Math.min(60_000, 2000 * 2 ** this.failures++));
  }

  /** Stops all timers. What was not sent stays on the device and is sent the next time. */
  async close(): Promise<void> {
    this.closed = true;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    await this.writeDisk();
  }
}
