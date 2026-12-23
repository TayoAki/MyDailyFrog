import { byOrder, type Changes, type Cover, type Id, type NewNotebook, type NotebookSummary, type Op, type Page, type PageElement } from '@frog/core';
import { createStore } from 'zustand/vanilla';
import { fetchFiles, keepFile, readFile, sentFile } from '@/data/files';
import { drop, keys, load, save } from '@/lib/kv';
import { api, ApiError, fileUrl, type Remote } from './api';

/**
 * A notebook on this device. Every edit is applied and stored here first and sent to
 * the server afterwards, so drawing never waits for the network and works offline.
 *
 * Instead of a queue of edits, only the keys of changed things are remembered. What is
 * sent is always their latest version, and the newest `updatedAt` wins on the server.
 */

export interface NotebookState {
  status: 'opening' | 'ready' | 'missing' | 'unreachable';
  summary: NotebookSummary | null;
  /** In reading order. */
  pages: Page[];
  elements: Record<Id, PageElement[]>;
  saving: 'saved' | 'saving' | 'offline' | 'stuck';
  problem: string | null;
  undoable: number;
  redoable: number;
}

interface Meta {
  rev: number;
  summary: NotebookSummary;
  pages: Page[];
  /** Set while the server does not know this notebook yet. */
  create: NewNotebook | null;
  /** Set for somebody who only has a link to it. */
  link?: string | null;
  /** Files of the pictures on its pages. */
  pictures: Id[];
}

const picturesIn = (elements: Record<Id, PageElement[]>): Id[] =>
  Object.values(elements).flatMap((list) => list.flatMap((el) => (el.type === 'image' ? [el.src] : [])));

/** `at` says when, and tells apart an edit that was sent from one made in the meantime. */
interface Mark {
  at: number;
  page?: Id;
}

interface PendingFile {
  id: Id;
  type: string;
}

type Swap<T> = Map<Id, [before: T | null, after: T | null]>;

interface Step {
  /** Where the change can be seen. */
  pageId: Id | null;
  pages: Swap<Page>;
  elements: Swap<PageElement>;
  /** Neighbouring steps with the same key become one, such as typing in one box. */
  key?: string;
  at: number;
}

export interface Edit {
  /** Pages to add or change. */
  pages?: Page[];
  removePages?: Id[];
  elements?: PageElement[];
  /** Elements to remove, all from pages that exist. */
  remove?: PageElement[];
  /** Page to return to when this is undone. */
  pageId?: Id | null;
  key?: string;
  /** Not made by the person, so there is nothing for them to undo. */
  quiet?: boolean;
}

const EMPTY: PageElement[] = [];
const MAX_STEPS = 200;
const MAX_OPS = 400;
const MAX_BATCH = 3_000_000;
/** A device that could not store something, for example because it is full, is asked again after this long. */
const RETRY_DISK = 5000;

export class Notebook {
  readonly store = createStore<NotebookState>(() => ({
    status: 'opening',
    summary: null,
    pages: [],
    elements: {},
    saving: 'saved',
    problem: null,
    undoable: 0,
    redoable: 0,
  }));

  private rev = 0;
  private create: NewNotebook | null = null;
  private dirty = new Map<string, Mark>();
  private files: PendingFile[] = [];
  /** Some pictures may not be on this device yet. */
  private newPictures = true;
  private done: Step[] = [];
  private undone: Step[] = [];

  private touched = { meta: false, dirty: false, files: false, pages: new Set<Id>() };
  private diskTimer: ReturnType<typeof setTimeout> | null = null;
  private diskWork: Promise<void> = Promise.resolve();

  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private syncDue = 0;
  private syncing: Promise<void> | null = null;
  private failures = 0;
  private batch = MAX_OPS;
  private closed = false;
  private clock = 0;
  private lostRights = false;

  constructor(
    readonly id: Id,
    public remote: Remote,
    private onSummary: (summary: NotebookSummary) => void = () => {},
  ) {}

  private get key(): string {
    return `nb/${this.id}/`;
  }

  get state(): NotebookState {
    return this.store.getState();
  }

  get canEdit(): boolean {
    const role = this.state.summary?.role;
    return (role === 'owner' || role === 'editor') && !this.state.summary?.trashedAt;
  }

  /** Something has not reached the server yet. */
  get unsent(): boolean {
    return this.dirty.size > 0 || this.files.length > 0 || this.create !== null;
  }

  /** The server has not even heard of it. */
  get unknown(): boolean {
    return this.create !== null;
  }

  // Opening and storing

  async open(): Promise<void> {
    const meta = await load<Meta>(`${this.key}meta`);
    if (meta) {
      const [marks, files, contents] = await Promise.all([
        load<[string, Mark][]>(`${this.key}dirty`),
        load<PendingFile[]>(`${this.key}files`),
        Promise.all(meta.pages.map(async (p) => [p.id, (await load<PageElement[]>(`${this.key}p/${p.id}`)) ?? EMPTY] as const)),
      ]);
      this.rev = meta.rev;
      this.create = meta.create;
      this.dirty = new Map(marks ?? []);
      this.files = files ?? [];
      this.store.setState({ status: 'ready', summary: meta.summary, pages: meta.pages, elements: Object.fromEntries(contents), saving: this.unsent ? 'saving' : 'saved' });
    }
    // Without a copy on this device, there is nothing to show until the server has answered.
    await (meta ? Promise.resolve(void this.sync()) : this.sync());
  }

  /** A new notebook appears at once and is sent to the server in the background. */
  async begin(input: NewNotebook, owner: { id: Id; name: string }): Promise<void> {
    const now = Date.now();
    this.create = input;
    const summary: NotebookSummary = {
      id: input.id,
      title: input.title,
      cover: input.cover,
      createdAt: now,
      updatedAt: now,
      rev: 0,
      role: 'owner',
      favorite: false,
      trashedAt: null,
      pageCount: input.content.length,
      shared: false,
      owner,
    };
    this.store.setState({
      status: 'ready',
      summary,
      pages: input.content.map((c) => c.page).sort(byOrder),
      elements: Object.fromEntries(input.content.map((c) => [c.page.id, c.elements])),
      saving: 'saving',
    });
    this.touched.meta = true;
    for (const c of input.content) this.touched.pages.add(c.page.id);
    await this.writeDisk();
    this.schedule(0);
  }

  private touchDisk(): void {
    // Somebody may have signed out while an answer was on its way. Nothing is stored after that.
    if (this.closed) return;
    this.diskTimer ??= setTimeout(() => void this.writeDisk(), 300);
  }

  /** Stores what has changed. */
  writeDisk(): Promise<void> {
    if (this.diskTimer) clearTimeout(this.diskTimer);
    this.diskTimer = null;
    const { meta, dirty, files, pages } = this.touched;
    this.touched = { meta: false, dirty: false, files: false, pages: new Set() };
    const s = this.state;
    if (!s.summary || !(meta || dirty || files || pages.size)) return this.diskWork;
    const out: Record<string, unknown> = {};
    if (meta || pages.size) out[`${this.key}meta`] = { rev: this.rev, summary: s.summary, pages: s.pages, create: this.create, link: this.remote.link, pictures: picturesIn(s.elements) } satisfies Meta;
    if (dirty) out[`${this.key}dirty`] = [...this.dirty];
    if (files) out[`${this.key}files`] = this.files;
    const kept = new Set(s.pages.map((p) => p.id));
    const gone: string[] = [];
    for (const id of pages) {
      if (kept.has(id)) out[`${this.key}p/${id}`] = s.elements[id] ?? EMPTY;
      else gone.push(`${this.key}p/${id}`);
    }
    // Without waiting for the last time to be done, because there may be no later. The storage keeps the order.
    this.diskWork = Promise.all([this.diskWork, save(out), drop(gone)]).then(
      () => {},
      (error) => {
        console.warn('Could not store the notebook on this device:', error);
        const again = this.touched;
        again.meta ||= meta;
        again.dirty ||= dirty;
        again.files ||= files;
        for (const id of pages) again.pages.add(id);
        if (!this.closed) this.diskTimer ??= setTimeout(() => void this.writeDisk(), RETRY_DISK);
      },
    );
    return this.diskWork;
  }

  // Editing

  /** Always later than anything seen or done here, also on a device with a slow clock. */
  private stamp(known = 0): number {
    this.clock = Math.max(Date.now(), this.clock + 1, known + 1);
    return this.clock;
  }

  private find(pageId: Id, id: Id): PageElement | null {
    return this.state.elements[pageId]?.find((el) => el.id === id) ?? null;
  }

  edit(edit: Edit): void {
    if (!this.canEdit) return;
    const s = this.state;
    const step: Step = { pageId: edit.pageId ?? edit.elements?.[0]?.pageId ?? edit.remove?.[0]?.pageId ?? null, pages: new Map(), elements: new Map(), key: edit.key, at: Date.now() };
    for (const p of edit.pages ?? []) step.pages.set(p.id, [s.pages.find((q) => q.id === p.id) ?? null, p]);
    for (const id of edit.removePages ?? []) {
      const page = s.pages.find((p) => p.id === id);
      if (page) step.pages.set(id, [page, null]);
    }
    for (const el of edit.elements ?? []) step.elements.set(el.id, [this.find(el.pageId, el.id), el]);
    for (const el of edit.remove ?? []) step.elements.set(el.id, [el, null]);
    if (!step.pages.size && !step.elements.size) return;
    if (edit.quiet) {
      this.put(step, 1);
      return;
    }

    const last = this.done.at(-1);
    if (step.key && last?.key === step.key && step.at - last.at < 60_000) {
      // The first "before" and the last "after" are what matter.
      for (const [id, [before, after]] of step.elements) last.elements.set(id, [last.elements.has(id) ? last.elements.get(id)![0] : before, after]);
      for (const [id, [before, after]] of step.pages) last.pages.set(id, [last.pages.has(id) ? last.pages.get(id)![0] : before, after]);
      last.at = step.at;
    } else {
      this.done.push(step);
      if (this.done.length > MAX_STEPS) this.done.shift();
    }
    this.undone = [];
    this.put(step, 1);
  }

  private put(step: Step, side: 0 | 1): void {
    const s = this.state;
    const elements = { ...s.elements };
    let known = 0;
    for (const [id, swap] of step.elements) {
      const pageId = (swap[0] ?? swap[1])!.pageId;
      known = Math.max(known, this.find(pageId, id)?.updatedAt ?? 0, swap[0]?.updatedAt ?? 0);
    }
    for (const [id, swap] of step.pages) known = Math.max(known, s.pages.find((p) => p.id === id)?.updatedAt ?? 0, swap[0]?.updatedAt ?? 0);
    const at = this.stamp(known);

    const byPage = new Map<Id, Map<Id, PageElement | null>>();
    for (const [id, swap] of step.elements) {
      const value = swap[side];
      const pageId = (value ?? swap[1 - side])!.pageId;
      if (!byPage.has(pageId)) byPage.set(pageId, new Map());
      byPage.get(pageId)!.set(id, value && { ...value, updatedAt: at });
      this.dirty.set(`e:${id}`, { at, page: pageId });
    }
    for (const [pageId, changes] of byPage) {
      const rest = (elements[pageId] ?? EMPTY).flatMap((el) => {
        if (!changes.has(el.id)) return [el];
        const next = changes.get(el.id);
        changes.delete(el.id);
        return next ? [next] : [];
      });
      elements[pageId] = [...rest, ...[...changes.values()].filter((el) => el !== null)];
      this.touched.pages.add(pageId);
    }
    let pages = s.pages;
    if (step.pages.size) {
      const list = new Map(pages.map((p) => [p.id, p]));
      for (const [id, swap] of step.pages) {
        const value = swap[side];
        if (value) list.set(id, { ...value, updatedAt: at });
        else list.delete(id);
        this.dirty.set(`p:${id}`, { at });
        this.touched.pages.add(id);
      }
      pages = [...list.values()].sort(byOrder);
    }
    this.touched.meta = true;
    this.touched.dirty = true;
    const now = Date.now();
    this.store.setState({
      elements,
      pages,
      saving: s.saving === 'offline' ? 'offline' : 'saving',
      summary: s.summary && { ...s.summary, updatedAt: now, pageCount: pages.length },
      undoable: this.done.length,
      redoable: this.undone.length,
    });
    this.touchDisk();
    this.schedule(700);
  }

  /** Returns the page to show, or null when there was nothing to undo. */
  undo(): { pageId: Id | null } | null {
    return this.travel(this.done, this.undone, 0);
  }

  redo(): { pageId: Id | null } | null {
    return this.travel(this.undone, this.done, 1);
  }

  private travel(from: Step[], to: Step[], side: 0 | 1): { pageId: Id | null } | null {
    if (!this.canEdit) return null;
    const step = from.pop();
    if (!step) return null;
    to.push(step);
    // The next edit starts a new step, even in the same text box.
    step.key = undefined;
    this.put(step, side);
    return { pageId: step.pageId };
  }

  setDetails(details: { title?: string; cover?: Cover }): void {
    const { summary } = this.state;
    if (!summary || !this.canEdit) return;
    const now = this.stamp();
    this.dirty.set('n', { at: now });
    this.touched.meta = this.touched.dirty = true;
    this.store.setState({ summary: { ...summary, ...details, updatedAt: now }, saving: 'saving' });
    this.onSummary(this.state.summary!);
    this.touchDisk();
    this.schedule(100);
  }

  /** Keeps a picture on this device and sends it before anything that shows it. */
  async addFile(id: Id, data: Uint8Array<ArrayBuffer>, type: string): Promise<void> {
    await keepFile(id, data);
    this.files.push({ id, type });
    this.touched.files = true;
    this.touchDisk();
    this.schedule(100);
  }

  // Sync

  private schedule(ms: number): void {
    if (this.closed) return;
    const now = Date.now();
    // Keeps pushing the moment back while someone is writing, but never by more than 3 seconds.
    const latest = this.syncDue ? Math.max(now, this.syncDue) : now + 3000;
    const at = Math.min(now + ms, latest);
    if (!this.syncDue) this.syncDue = latest;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => void this.sync(), at - now);
  }

  /** The server has something newer than we do. */
  poke(rev: number): void {
    if (rev <= this.rev) return;
    if (!this.syncing) void this.sync();
    else
      void this.syncing.then(() => {
        if (rev > this.rev) void this.sync();
      });
  }

  /** The connection may be back, or the rights may have changed. What is on its way could still fail, or bring what was there before. */
  async askAgain(): Promise<void> {
    await this.syncing;
    this.failures = 0;
    await this.sync();
  }

  /** Makes sure that the server knows the last edit. What is on its way may have left before it. Resolves when done, also when it failed. */
  async send(): Promise<void> {
    if (!this.unsent) return;
    await this.syncing;
    if (this.unsent) await this.sync();
  }

  /** Resolves once the server knows everything. Without a connection, that takes until it is back. */
  async sent(): Promise<void> {
    await this.send();
    const done = () => !this.unsent || this.state.status === 'missing';
    if (done()) return;
    await new Promise<void>((resolve) => {
      const stop = this.store.subscribe(() => {
        if (!done()) return;
        stop();
        resolve();
      });
    });
  }

  /** Sends and fetches everything, or waits for the request that is on its way. Resolves when done, also when it failed. */
  sync(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.syncing) return this.syncing;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = null;
    this.syncDue = 0;
    this.syncing = this.run().finally(() => {
      this.syncing = null;
      // Edits made while the last request was on its way.
      if (this.unsent && !this.syncTimer && this.state.saving === 'saving') this.schedule(200);
    });
    return this.syncing;
  }

  private async run(): Promise<void> {
    try {
      if (this.create) {
        await api.create(this.remote, this.create);
        this.create = null;
        this.touched.meta = true;
        this.touchDisk();
      }
      // Edits made while this runs wait for the next round, so drawing does not cause a stream of requests.
      let more = true;
      while (more && !this.closed) {
        await this.sendFiles();
        const { ops, sent } = this.nextOps();
        more = this.dirty.size > sent.size;
        let changes: Changes;
        try {
          changes = ops.length ? await api.sync(this.remote, this.id, ops, this.rev) : await api.changes(this.remote, this.id, this.rev);
        } catch (error) {
          if (error instanceof ApiError && error.status === 400 && ops.length) {
            // One change the server will never take must not hold back all the others.
            if (ops.length > 1) this.batch = Math.ceil(ops.length / 2);
            else {
              console.warn('Left out a change the server refused:', error.message);
              this.clear(sent);
            }
            more = true;
            continue;
          }
          throw error;
        }
        this.batch = MAX_OPS;
        this.clear(sent);
        this.take(changes);
      }
      this.failures = 0;
      if (this.canEdit) this.lostRights = false;
      this.store.setState({ saving: this.unsent ? 'saving' : 'saved', problem: this.lostRights ? this.state.problem : null, status: 'ready' });
      this.fetchPictures();
    } catch (error) {
      this.fail(error);
    }
  }

  /** Pages that nobody has looked at yet need their pictures too when there is no connection. */
  private fetchPictures(): void {
    if (!this.newPictures) return;
    this.newPictures = false;
    void fetchFiles(picturesIn(this.state.elements), (id) => fileUrl(this.remote, id));
  }

  private async sendFiles(): Promise<void> {
    while (this.files.length) {
      const file = this.files[0]!;
      const data = await readFile(file.id);
      if (data) await api.upload(this.remote, this.id, file.id, data, file.type);
      this.files = this.files.filter((f) => f !== file);
      this.touched.files = true;
      this.touchDisk();
      await sentFile(file.id);
    }
  }

  private nextOps(): { ops: Op[]; sent: Map<string, number> } {
    const s = this.state;
    const ops: Op[] = [];
    const sent = new Map<string, number>();
    let size = 0;
    // A page has to exist before something can be put on it.
    const marks = [...this.dirty].sort(([a], [b]) => (a[0] === 'e' ? 1 : 0) - (b[0] === 'e' ? 1 : 0));
    for (const [key, mark] of marks) {
      if (ops.length >= this.batch || size > MAX_BATCH) break;
      const id = key.slice(2);
      if (key === 'n') {
        if (s.summary) ops.push({ op: 'notebook', title: s.summary.title, cover: s.summary.cover, at: mark.at });
      } else if (key[0] === 'p') {
        const page = s.pages.find((p) => p.id === id);
        ops.push(page ? { op: 'page', page } : { op: 'page.delete', id, at: mark.at });
      } else {
        const element = this.find(mark.page!, id);
        ops.push(element ? { op: 'element', element } : { op: 'element.delete', id, pageId: mark.page!, at: mark.at });
        if (element?.type === 'stroke') size += element.points.length * 6;
      }
      sent.set(key, mark.at);
    }
    return { ops, sent };
  }

  /**
   * Stores and sends everything at once, because the app goes to the background. With `last`, the tab is being closed:
   * nobody will hear the answer, so all of it still counts as not sent, and is sent again the next time.
   */
  leave(last: boolean): void {
    void this.writeDisk();
    if (!this.unsent) return;
    if (!last) void this.send();
    else if (this.create) void api.create(this.remote, this.create, true).catch(() => {});
    // Pictures go before anything that shows them, and they are too big for this moment.
    else if (!this.files.length) void api.sync(this.remote, this.id, this.nextOps().ops, this.rev, true).catch(() => {});
  }

  private clear(sent: Map<string, number>): void {
    for (const [key, at] of sent) if (this.dirty.get(key)?.at === at) this.dirty.delete(key);
    this.touched.dirty = true;
    this.touchDisk();
  }

  /** Takes over what the server has, except where there is a newer edit here. */
  private take(changes: Changes): void {
    const s = this.state;
    const keep = (key: string) => this.dirty.has(key);

    const pages = new Map((changes.full ? s.pages.filter((p) => keep(`p:${p.id}`)) : s.pages).map((p) => [p.id, p]));
    for (const p of changes.pages) if (!keep(`p:${p.id}`)) pages.set(p.id, p);
    for (const id of changes.deletedPages) if (!keep(`p:${id}`)) pages.delete(id);

    const elements = changes.full ? {} : { ...s.elements };
    const incoming = new Map<Id, PageElement[]>();
    for (const el of changes.elements) {
      if (keep(`e:${el.id}`)) continue;
      if (el.type === 'image') this.newPictures = true;
      if (!incoming.has(el.pageId)) incoming.set(el.pageId, []);
      incoming.get(el.pageId)!.push(el);
    }
    const deleted = new Set(changes.deletedElements.filter((id) => !keep(`e:${id}`)));
    const affected = new Set<Id>(changes.full ? [...pages.keys(), ...incoming.keys()] : incoming.keys());
    if (deleted.size) for (const [pageId, list] of Object.entries(s.elements)) if (list.some((el) => deleted.has(el.id))) affected.add(pageId);

    for (const pageId of affected) {
      const before = s.elements[pageId] ?? EMPTY;
      const next = new Map((incoming.get(pageId) ?? EMPTY).map((el) => [el.id, el]));
      let changed = false;
      const list = before.flatMap((el) => {
        const fresh = next.get(el.id);
        next.delete(el.id);
        // Our own edit coming back is not a change, so nothing is drawn again.
        if (fresh && fresh.updatedAt !== el.updatedAt) {
          changed = true;
          return [fresh];
        }
        if (!fresh && (deleted.has(el.id) || (changes.full && !keep(`e:${el.id}`)))) {
          changed = true;
          return [];
        }
        return [el];
      });
      if (next.size) changed = true;
      elements[pageId] = changed ? [...list, ...next.values()] : before;
      if (changed) this.touched.pages.add(pageId);
    }

    const mine = keep('n') && s.summary ? { title: s.summary.title, cover: s.summary.cover } : {};
    const summary = { ...changes.notebook, ...mine };
    const samePages = pages.size === s.pages.length && s.pages.every((p) => pages.get(p.id) === p || pages.get(p.id)?.updatedAt === p.updatedAt);
    this.rev = changes.rev;
    this.touched.meta = true;
    this.store.setState({ elements, summary, pages: samePages ? s.pages : [...pages.values()].sort(byOrder), status: 'ready' });
    this.onSummary(summary);
    this.touchDisk();
  }

  private fail(error: unknown): void {
    const problem = error instanceof ApiError ? error : new ApiError('Something went wrong. Your work is kept on this device.', 500, 'failed');
    if (!(error instanceof ApiError)) console.error(error);
    const opened = this.state.status === 'ready';

    if (problem.status === 404) {
      this.store.setState({ status: 'missing', problem: problem.message });
      return;
    }
    if (problem.status === 403) {
      // Editing rights ended. What was not sent can no longer be, so show what is really there.
      this.dirty.clear();
      this.files = [];
      this.rev = 0;
      this.touched.dirty = this.touched.files = true;
      this.lostRights = true;
      this.store.setState({ problem: 'You can only read this notebook now.' });
      // The request that was refused counts as being on its way until this has ended.
      if (this.failures++ < 2) void this.syncing?.then(() => this.sync());
      return;
    }
    const offline = problem.offline || problem.status === 401;
    this.store.setState({
      saving: offline ? 'offline' : 'stuck',
      problem: offline ? null : problem.message,
      status: opened ? 'ready' : 'unreachable',
    });
    const wait = Math.min(60_000, 2000 * 2 ** this.failures++);
    if (!this.closed && problem.status !== 401) {
      if (this.syncTimer) clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => void this.sync(), wait);
    }
  }

  /** Stops all timers. Unsent edits stay on the device and are sent the next time. */
  async close(): Promise<void> {
    this.closed = true;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    if (this.state.summary) this.onSummary(this.state.summary);
    await this.writeDisk();
  }
}

/** Notebooks with edits that never reached the server, for example after a crash. */
export async function unsentNotebooks(): Promise<{ id: Id; link: string | null }[]> {
  const out: { id: Id; link: string | null }[] = [];
  for (const key of await keys('nb/')) {
    const [, id, part] = key.split('/');
    if (part !== 'meta') continue;
    const meta = await load<Meta>(key);
    if (meta?.create || (await load<unknown[]>(`nb/${id}/dirty`))?.length) out.push({ id: id!, link: meta?.link ?? null });
  }
  return out;
}

/** What this device has of a notebook, or null. */
export const stored = (id: Id): Promise<{ rev: number; pictures: Id[] } | null> => load<Meta>(`nb/${id}/meta`);

export async function forgetNotebook(id: Id): Promise<void> {
  await drop(await keys(`nb/${id}/`));
}
