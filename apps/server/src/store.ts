import fs from 'node:fs';
import path from 'node:path';
import {
  newId,
  pageText,
  starterPages,
  type Changes,
  type Cover,
  type LinkAccess,
  type NotebookSummary,
  type Op,
  type Page,
  type PageElement,
  type Role,
} from '@frog/core';
import type { Db } from './db';
import type { Env } from './env';
import { notFound, Refusal } from './http';
import type { Live } from './live';
import { newToken } from './tokens';

export interface User {
  id: string;
  email: string;
  name: string;
  created_at: number;
}

/** Who is asking: a signed-in person, someone holding a share link, or both. */
export interface Caller {
  user: User | null;
  link: string | null;
}

interface NotebookRow {
  id: string;
  owner_id: string;
  title: string;
  cover: string;
  created_at: number;
  updated_at: number;
  meta_at: number;
  rev: number;
  trashed_at: number | null;
  link_token: string | null;
  link_access: LinkAccess;
}

interface PageRow {
  id: string;
  title: string;
  template: string;
  position: number;
  created_at: number;
  updated_at: number;
  deleted: number;
  rev: number;
  words: string;
}

/** Files are in a notebook. Those somebody showed Pip in the planner belong to that person instead. */
export type FilePlace = { notebookId: string } | { userId: string };

export interface FileRow {
  id: string;
  notebook_id: string | null;
  user_id: string | null;
  mime: string;
  size: number;
}

interface ElementRow {
  id: string;
  page_id: string;
  data: string | null;
}

const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };
export const TRASH_DAYS = 30;
const MAX_NOTEBOOKS = 500;

const toPage = (r: PageRow): Page => ({
  id: r.id,
  title: r.title,
  template: r.template,
  order: r.position,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** Everything the server knows about notebooks. Routes, Pip and the scheduler all go through here. */
export class Store {
  readonly filesDir: string;

  constructor(
    readonly db: Db,
    private env: Env,
    private live: Live,
  ) {
    this.filesDir = path.join(env.dataDir, 'files');
    fs.mkdirSync(this.filesDir, { recursive: true });
  }

  // People

  user(id: string): User | undefined {
    return this.db.get<User>('SELECT * FROM users WHERE id = ?', id);
  }

  userByEmail(email: string): User | undefined {
    return this.db.get<User>('SELECT * FROM users WHERE email = ?', email);
  }

  /** Finds the account for a proven email address, or opens one with the starter notebook. */
  ensureUser(email: string, name?: string): { user: User; isNew: boolean } {
    const found = this.userByEmail(email);
    if (found) return { user: found, isNew: false };
    const invited = this.db.get('SELECT 1 FROM members WHERE email = ? LIMIT 1', email);
    if (this.env.signups === 'closed' && email !== this.env.ownerEmail && !invited) {
      throw new Refusal(403, 'This server is not open for new accounts. Ask its owner for an invitation.', 'signups_closed');
    }
    const now = Date.now();
    const user: User = { id: newId(), email, name: (name?.trim() || nameFromEmail(email)).slice(0, 80), created_at: now };
    this.db.tx(() => {
      this.db.run('INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)', user.id, user.email, user.name, now);
      this.createNotebook(user, { id: newId(), title: 'Plant biology', cover: { art: 'petals', turn: 0 }, content: starterPages(now, () => newId()) });
    });
    return { user, isNew: true };
  }

  deleteUser(user: User): void {
    const files = this.db.all<FileRow>('SELECT * FROM files WHERE user_id = ? OR notebook_id IN (SELECT id FROM notebooks WHERE owner_id = ?)', user.id, user.id);
    const shared = this.db.all<{ id: string }>('SELECT id FROM notebooks WHERE owner_id = ?', user.id);
    this.db.tx(() => {
      this.db.run('DELETE FROM members WHERE email = ?', user.email);
      this.db.run('DELETE FROM users WHERE id = ?', user.id);
    });
    for (const n of shared) this.live.toNotebook(n.id, { type: 'closed', id: n.id });
    for (const f of files) this.releaseFile(f);
  }

  // Access

  private row(id: string): NotebookRow | undefined {
    return this.db.get<NotebookRow>('SELECT * FROM notebooks WHERE id = ?', id);
  }

  private roleIn(n: NotebookRow, caller: Caller): Role | null {
    if (caller.user && n.owner_id === caller.user.id) return 'owner';
    if (n.trashed_at) return null;
    let role: Role | null = null;
    if (caller.user) {
      role = this.db.get<{ role: Role }>('SELECT role FROM members WHERE notebook_id = ? AND email = ?', n.id, caller.user.email)?.role ?? null;
    }
    if (caller.link && n.link_token === caller.link && n.link_access !== 'off') {
      const linked: Role = n.link_access === 'edit' ? 'editor' : 'viewer';
      if (!role || RANK[linked] > RANK[role]) role = linked;
    }
    return role;
  }

  role(id: string, caller: Caller): Role | null {
    const n = this.row(id);
    return n ? this.roleIn(n, caller) : null;
  }

  /** The notebook, if the caller may use it this way. A stranger cannot tell it exists. */
  need(id: string, caller: Caller, atLeast: Role): NotebookRow & { role: Role } {
    const n = this.row(id);
    const role = n && this.roleIn(n, caller);
    if (!n || !role) throw notFound('That notebook');
    if (RANK[role] < RANK[atLeast]) {
      throw new Refusal(403, atLeast === 'owner' ? 'Only the owner can do that.' : 'You can read this notebook but not change it.', 'read_only');
    }
    return { ...n, role };
  }

  // The shelf

  private summary(n: NotebookRow, role: Role, userId: string | null): NotebookSummary {
    const pages = this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM pages WHERE notebook_id = ? AND deleted = 0', n.id)!.n;
    const members = this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM members WHERE notebook_id = ?', n.id)!.n;
    const owner = this.user(n.owner_id)!;
    return {
      id: n.id,
      title: n.title,
      cover: JSON.parse(n.cover) as Cover,
      createdAt: n.created_at,
      updatedAt: n.updated_at,
      rev: n.rev,
      role,
      favorite: Boolean(userId && this.db.get('SELECT 1 FROM favorites WHERE user_id = ? AND notebook_id = ?', userId, n.id)),
      trashedAt: n.trashed_at,
      pageCount: pages,
      shared: members > 0 || n.link_access !== 'off',
      owner: { id: owner.id, name: owner.name },
    };
  }

  describe(id: string, caller: Caller): NotebookSummary {
    const n = this.need(id, caller, 'viewer');
    return this.summary(n, n.role, caller.user?.id ?? null);
  }

  shelf(user: User): NotebookSummary[] {
    const own = this.db.all<NotebookRow>('SELECT * FROM notebooks WHERE owner_id = ?', user.id).map((n) => this.summary(n, 'owner', user.id));
    const shared = this.db
      .all<NotebookRow & { role: Role }>(
        'SELECT n.*, m.role FROM notebooks n JOIN members m ON m.notebook_id = n.id WHERE m.email = ? AND n.owner_id <> ? AND n.trashed_at IS NULL',
        user.email,
        user.id,
      )
      .map((n) => this.summary(n, n.role, user.id));
    return [...own, ...shared].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  search(user: User, query: string): { notebookId: string; pageId: string; title: string; excerpt: string }[] {
    const like = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.db
      .all<{ notebook_id: string; id: string; title: string; words: string }>(
        `SELECT p.notebook_id, p.id, p.title, p.words FROM pages p JOIN notebooks n ON n.id = p.notebook_id
         WHERE p.deleted = 0 AND n.trashed_at IS NULL AND (p.words LIKE ? ESCAPE '\\' OR p.title LIKE ? ESCAPE '\\')
           AND (n.owner_id = ? OR EXISTS (SELECT 1 FROM members m WHERE m.notebook_id = n.id AND m.email = ?))
         ORDER BY p.updated_at DESC LIMIT 40`,
        like,
        like,
        user.id,
        user.email,
      )
      .map((r) => ({ notebookId: r.notebook_id, pageId: r.id, title: r.title, excerpt: excerpt(r.words, query) }));
  }

  createNotebook(
    user: User,
    input: { id: string; title: string; cover: Cover; content: { page: Page; elements: PageElement[] }[] },
  ): NotebookSummary {
    const existing = this.row(input.id);
    if (existing) {
      // A retry after a lost answer must not fail or create a second notebook.
      if (existing.owner_id !== user.id) throw new Refusal(409, 'That notebook id is taken.', 'conflict');
      return this.summary(existing, 'owner', user.id);
    }
    if (this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM notebooks WHERE owner_id = ?', user.id)!.n >= MAX_NOTEBOOKS) {
      throw new Refusal(409, `You have ${MAX_NOTEBOOKS} notebooks. Delete some before you add more.`, 'full');
    }
    const now = Date.now();
    this.db.tx(() => {
      this.db.run(
        'INSERT INTO notebooks (id, owner_id, title, cover, created_at, updated_at, meta_at, rev) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
        input.id,
        user.id,
        input.title,
        JSON.stringify(input.cover),
        now,
        now,
        now,
      );
      for (const { page, elements } of input.content) {
        this.putPage(input.id, page, 1, now);
        for (const el of elements) this.putElement(input.id, { ...el, pageId: page.id }, 1, now);
        this.index(input.id, page.id);
      }
    });
    this.live.toUser(user.id, { type: 'shelf' });
    return this.summary(this.row(input.id)!, 'owner', user.id);
  }

  duplicate(id: string, caller: Caller & { user: User }): NotebookSummary {
    const n = this.need(id, caller, 'viewer');
    const now = Date.now();
    const content = this.pages(id).map((page) => {
      const pageId = newId();
      const groups = new Map<string, string>();
      return {
        page: { ...page, id: pageId, createdAt: now, updatedAt: now },
        elements: this.elements(id, page.id).map((el) => {
          if (el.group && !groups.has(el.group)) groups.set(el.group, newId());
          return { ...el, id: newId(), pageId, group: el.group && groups.get(el.group), updatedAt: now };
        }),
      };
    });
    return this.createNotebook(caller.user, { id: newId(), title: `${n.title} copy`.slice(0, 120), cover: JSON.parse(n.cover) as Cover, content });
  }

  setFavorite(id: string, caller: Caller & { user: User }, on: boolean): void {
    this.need(id, caller, 'viewer');
    if (on) this.db.run('INSERT OR IGNORE INTO favorites (user_id, notebook_id) VALUES (?, ?)', caller.user.id, id);
    else this.db.run('DELETE FROM favorites WHERE user_id = ? AND notebook_id = ?', caller.user.id, id);
    this.live.toUser(caller.user.id, { type: 'shelf' });
  }

  setTrashed(id: string, caller: Caller, on: boolean): void {
    this.need(id, caller, 'owner');
    this.db.run('UPDATE notebooks SET trashed_at = ? WHERE id = ?', on ? Date.now() : null, id);
    this.audienceChanged(id);
  }

  deleteForever(id: string, caller: Caller): void {
    const n = this.need(id, caller, 'owner');
    if (!n.trashed_at) throw new Refusal(409, 'Move the notebook to the trash first.', 'not_trashed');
    this.erase(id);
    this.live.toUser(n.owner_id, { type: 'shelf' });
  }

  private erase(id: string): void {
    const files = this.db.all<FileRow>('SELECT * FROM files WHERE notebook_id = ?', id);
    this.db.run('DELETE FROM notebooks WHERE id = ?', id);
    for (const f of files) this.releaseFile(f);
  }

  emptyOldTrash(now = Date.now()): number {
    const old = this.db.all<{ id: string }>('SELECT id FROM notebooks WHERE trashed_at < ?', now - TRASH_DAYS * 86_400_000);
    for (const n of old) this.erase(n.id);
    return old.length;
  }

  // Pages and what is on them

  pages(notebookId: string): Page[] {
    return this.db
      .all<PageRow>('SELECT * FROM pages WHERE notebook_id = ? AND deleted = 0 ORDER BY position, id', notebookId)
      .map(toPage);
  }

  page(notebookId: string, pageId: string): Page | null {
    const r = this.db.get<PageRow>('SELECT * FROM pages WHERE notebook_id = ? AND id = ? AND deleted = 0', notebookId, pageId);
    return r ? toPage(r) : null;
  }

  words(notebookId: string, pageId: string): string {
    return this.db.get<{ words: string }>('SELECT words FROM pages WHERE notebook_id = ? AND id = ?', notebookId, pageId)?.words ?? '';
  }

  elements(notebookId: string, pageId: string): PageElement[] {
    return this.db
      .all<ElementRow>('SELECT * FROM elements WHERE notebook_id = ? AND page_id = ? AND data IS NOT NULL', notebookId, pageId)
      .map((r) => JSON.parse(r.data!) as PageElement);
  }

  changes(id: string, caller: Caller, since: number): Changes {
    const n = this.need(id, caller, 'viewer');
    const full = since <= 0 || since > n.rev;
    const from = full ? 0 : since;
    const pages = this.db.all<PageRow>('SELECT * FROM pages WHERE notebook_id = ? AND rev > ?', id, from);
    const rows = this.db.all<ElementRow>(
      `SELECT e.id, e.page_id, e.data FROM elements e JOIN pages p ON p.notebook_id = e.notebook_id AND p.id = e.page_id
       WHERE e.notebook_id = ? AND e.rev > ? AND p.deleted = 0`,
      id,
      from,
    );
    return {
      rev: n.rev,
      full,
      notebook: this.summary(n, n.role, caller.user?.id ?? null),
      pages: pages.filter((p) => !p.deleted).map(toPage),
      elements: rows.filter((r) => r.data !== null).map((r) => JSON.parse(r.data!) as PageElement),
      deletedPages: full ? [] : pages.filter((p) => p.deleted).map((p) => p.id),
      deletedElements: full ? [] : rows.filter((r) => r.data === null).map((r) => r.id),
    };
  }

  /**
   * Applies edits from a device. The newest edit to each page or element wins, so the
   * order in which offline devices come back does not matter.
   */
  apply(id: string, caller: Caller, ops: Op[]): number {
    const n = this.need(id, caller, 'editor');
    if (n.trashed_at) throw new Refusal(409, 'This notebook is in the trash. Restore it to make changes.', 'trashed');
    if (!ops.length) return n.rev;
    const now = Date.now();
    const rev = n.rev + 1;
    let shelfChanged = false;
    const touched = new Set<string>();
    this.db.tx(() => {
      for (const op of ops) {
        switch (op.op) {
          case 'notebook': {
            const at = Math.min(op.at, now);
            const changed = this.db.run(
              'UPDATE notebooks SET title = COALESCE(?, title), cover = COALESCE(?, cover), meta_at = ? WHERE id = ? AND meta_at <= ?',
              op.title ?? null,
              op.cover ? JSON.stringify(op.cover) : null,
              at,
              id,
              at,
            );
            shelfChanged ||= changed > 0;
            break;
          }
          case 'page':
            if (this.putPage(id, op.page, rev, now)) shelfChanged = true;
            touched.add(op.page.id);
            break;
          case 'page.delete':
            this.db.run(
              'UPDATE pages SET deleted = 1, updated_at = ?, rev = ? WHERE notebook_id = ? AND id = ? AND deleted = 0 AND updated_at <= ?',
              Math.min(op.at, now),
              rev,
              id,
              op.id,
              Math.min(op.at, now),
            );
            shelfChanged = true;
            break;
          case 'element':
            this.putElement(id, op.element, rev, now);
            touched.add(op.element.pageId);
            break;
          case 'element.delete':
            this.db.run(
              'UPDATE elements SET data = NULL, updated_at = ?, rev = ? WHERE notebook_id = ? AND id = ? AND updated_at <= ?',
              Math.min(op.at, now),
              rev,
              id,
              op.id,
              Math.min(op.at, now),
            );
            touched.add(op.pageId);
            break;
        }
      }
      for (const pageId of touched) this.index(id, pageId);
      this.db.run('UPDATE notebooks SET rev = ?, updated_at = ? WHERE id = ?', rev, now, id);
    });
    this.live.toNotebook(id, { type: 'notebook', id, rev });
    if (shelfChanged) this.shelfChanged(id);
    return rev;
  }

  /** Returns true when the page is new, came back, or its place on the shelf card changed. */
  private putPage(notebookId: string, page: Page, rev: number, now: number): boolean {
    const before = this.db.get<PageRow>('SELECT * FROM pages WHERE notebook_id = ? AND id = ?', notebookId, page.id);
    const at = Math.min(page.updatedAt, now);
    if (before && before.updated_at > at) return false;
    this.db.run(
      `INSERT INTO pages (notebook_id, id, title, template, position, created_at, updated_at, rev) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET title = excluded.title, template = excluded.template, position = excluded.position,
         updated_at = excluded.updated_at, rev = excluded.rev, deleted = 0`,
      notebookId,
      page.id,
      page.title,
      page.template,
      page.order,
      Math.min(page.createdAt, now),
      at,
      rev,
    );
    // Other devices dropped this page's content when it was deleted, so send it again.
    if (before?.deleted) this.db.run('UPDATE elements SET rev = ? WHERE notebook_id = ? AND page_id = ?', rev, notebookId, page.id);
    return !before || Boolean(before.deleted);
  }

  private putElement(notebookId: string, el: PageElement, rev: number, now: number): void {
    const at = Math.min(el.updatedAt, now);
    this.db.run(
      `INSERT INTO elements (notebook_id, id, page_id, data, updated_at, rev)
       SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM pages WHERE notebook_id = ? AND id = ?)
       ON CONFLICT DO UPDATE SET page_id = excluded.page_id, data = excluded.data, updated_at = excluded.updated_at, rev = excluded.rev
         WHERE excluded.updated_at >= elements.updated_at`,
      notebookId,
      el.id,
      el.pageId,
      JSON.stringify({ ...el, updatedAt: at }),
      at,
      rev,
      notebookId,
      el.pageId,
    );
  }

  private index(notebookId: string, pageId: string): void {
    this.db.run(
      'UPDATE pages SET words = ? WHERE notebook_id = ? AND id = ?',
      pageText(this.elements(notebookId, pageId)),
      notebookId,
      pageId,
    );
  }

  // Sharing

  sharing(id: string, caller: Caller) {
    const n = this.need(id, caller, 'viewer');
    const owner = this.user(n.owner_id)!;
    const people = this.db
      .all<{ email: string; role: Role; name: string | null }>(
        'SELECT m.email, m.role, u.name FROM members m LEFT JOIN users u ON u.email = m.email WHERE m.notebook_id = ? ORDER BY m.created_at',
        id,
      )
      .map((m) => ({ email: m.email, name: m.name, role: m.role }));
    const signedIn = Boolean(caller.user) && (n.role === 'owner' || people.some((p) => p.email === caller.user!.email));
    return {
      role: n.role,
      owner: { name: owner.name, email: signedIn ? owner.email : null },
      // Someone who only has the link should not learn who else was invited.
      people: signedIn ? people : [],
      link: { access: n.link_access, token: n.role === 'owner' || n.role === 'editor' ? n.link_token : null },
    };
  }

  setMember(id: string, caller: Caller, email: string, role: 'editor' | 'viewer'): { added: boolean; title: string } {
    const n = this.need(id, caller, 'owner');
    if (this.user(n.owner_id)!.email === email) throw new Refusal(400, 'You already own this notebook.', 'is_owner');
    const before = this.db.get('SELECT 1 FROM members WHERE notebook_id = ? AND email = ?', id, email);
    if (!before && this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM members WHERE notebook_id = ?', id)!.n >= 100) {
      throw new Refusal(409, 'A notebook can be shared with up to 100 people.', 'full');
    }
    this.db.run(
      'INSERT INTO members (notebook_id, email, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET role = excluded.role',
      id,
      email,
      role,
      Date.now(),
    );
    this.audienceChanged(id);
    return { added: !before, title: n.title };
  }

  removeMember(id: string, caller: Caller, email: string): void {
    const n = this.need(id, caller, 'viewer');
    if (n.role !== 'owner' && caller.user?.email !== email) throw new Refusal(403, 'Only the owner can do that.', 'read_only');
    const person = this.userByEmail(email);
    this.db.tx(() => {
      this.db.run('DELETE FROM members WHERE notebook_id = ? AND email = ?', id, email);
      if (person) {
        this.db.run('DELETE FROM favorites WHERE notebook_id = ? AND user_id = ?', id, person.id);
        this.db.run('DELETE FROM schedules WHERE notebook_id = ? AND user_id = ?', id, person.id);
      }
    });
    if (person) this.live.toUser(person.id, { type: 'shelf' });
    this.audienceChanged(id);
  }

  setLink(id: string, caller: Caller, access: LinkAccess, renew = false): { access: LinkAccess; token: string | null } {
    const n = this.need(id, caller, 'owner');
    const token = access === 'off' ? n.link_token : !n.link_token || renew ? newToken('link') : n.link_token;
    this.db.run('UPDATE notebooks SET link_access = ?, link_token = ? WHERE id = ?', access, token, id);
    this.audienceChanged(id);
    return { access, token: access === 'off' ? null : token };
  }

  byLink(token: string): NotebookRow {
    const n = this.db.get<NotebookRow>('SELECT * FROM notebooks WHERE link_token = ?', token);
    if (!n || n.link_access === 'off' || n.trashed_at) {
      throw new Refusal(404, 'This link no longer works. Ask the person who sent it for a new one.', 'link_ended');
    }
    return n;
  }

  /** Keeps a notebook opened from a link on the caller's own shelf. */
  join(token: string, user: User): NotebookSummary {
    const n = this.byLink(token);
    if (n.owner_id !== user.id) {
      const role = n.link_access === 'edit' ? 'editor' : 'viewer';
      this.db.run('INSERT OR IGNORE INTO members (notebook_id, email, role, created_at) VALUES (?, ?, ?, ?)', n.id, user.email, role, Date.now());
      this.live.toUser(user.id, { type: 'shelf' });
    }
    return this.describe(n.id, { user, link: token });
  }

  private audience(id: string): string[] {
    return this.db
      .all<{ id: string }>(
        `SELECT owner_id AS id FROM notebooks WHERE id = ?
         UNION SELECT u.id FROM members m JOIN users u ON u.email = m.email WHERE m.notebook_id = ?`,
        id,
        id,
      )
      .map((r) => r.id);
  }

  private shelfChanged(id: string): void {
    for (const userId of this.audience(id)) this.live.toUser(userId, { type: 'shelf' });
  }

  /** Someone gained or lost access, or their role changed. */
  private audienceChanged(id: string): void {
    this.shelfChanged(id);
    const n = this.row(id);
    if (!n) return;
    this.live.recheck(id, (userId, link) => {
      const user = userId ? (this.user(userId) ?? null) : null;
      return this.roleIn(n, { user, link }) !== null;
    });
    this.live.toNotebook(id, { type: 'access', id });
  }

  // Files

  storageUsed(userId: string): number {
    return this.db.get<{ n: number | null }>(
      'SELECT SUM(size) AS n FROM files WHERE user_id = ? OR notebook_id IN (SELECT id FROM notebooks WHERE owner_id = ?)',
      userId,
      userId,
    )?.n ?? 0;
  }

  filePath(id: string): string {
    if (!/^[0-9A-Za-z_-]{6,64}$/.test(id)) throw notFound('That file');
    return path.join(this.filesDir, id);
  }

  file(id: string): FileRow | undefined {
    return this.db.get('SELECT * FROM files WHERE id = ?', id);
  }

  /** The file, if it is there and belongs to this place. */
  fileIn(place: FilePlace, id: string): FileRow | undefined {
    const f = this.file(id);
    return f && ('notebookId' in place ? f.notebook_id === place.notebookId : f.user_id === place.userId) ? f : undefined;
  }

  addFile(place: FilePlace, id: string, mime: string, data: Uint8Array): void {
    if (this.fileIn(place, id)) return;
    if (this.file(id)) throw new Refusal(409, 'That file id is taken.', 'conflict');
    fs.writeFileSync(this.filePath(id), data);
    this.recordFile(place, id, mime, data.byteLength);
  }

  recordFile(place: FilePlace, id: string, mime: string, size: number): void {
    const { notebookId = null, userId = null } = { ...place } as { notebookId?: string; userId?: string };
    this.db.run('INSERT INTO files (id, notebook_id, user_id, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, notebookId, userId, mime, size, Date.now());
  }

  /** Forgets what somebody showed Pip in the planner. */
  dropPlannerFiles(user: User): void {
    const files = this.db.all<FileRow>('SELECT * FROM files WHERE user_id = ?', user.id);
    this.db.run('DELETE FROM files WHERE user_id = ?', user.id);
    for (const f of files) this.releaseFile(f);
  }

  /** After its notebook is gone, a file is deleted unless a copied notebook still shows it. */
  private releaseFile(f: FileRow): void {
    const inUse = this.db.get<{ id: string }>(
      'SELECT notebook_id AS id FROM elements WHERE data LIKE ? UNION SELECT id FROM notebooks WHERE cover LIKE ? LIMIT 1',
      `%"src":"${f.id}"%`,
      `%"image":"${f.id}"%`,
    );
    if (inUse) this.recordFile({ notebookId: inUse.id }, f.id, f.mime, f.size);
    else fs.rmSync(this.filePath(f.id), { force: true });
  }

  // Notifications

  notify(userId: string, note: { title: string; body: string; notebookId?: string; pageId?: string }): void {
    const id = newId();
    this.db.run(
      'INSERT INTO notifications (id, user_id, title, body, notebook_id, page_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id,
      userId,
      note.title,
      note.body,
      note.notebookId ?? null,
      note.pageId ?? null,
      Date.now(),
    );
    this.live.toUser(userId, { type: 'notification', id, title: note.title, body: note.body, notebookId: note.notebookId ?? null, pageId: note.pageId ?? null });
  }
}

export function nameFromEmail(address: string): string {
  const words = address
    .split('@')[0]!
    .split('+')[0]!
    .split(/[._-]+/)
    .filter((w) => /[a-z]/i.test(w));
  return words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ') || 'Friend';
}

function excerpt(words: string, query: string): string {
  // The markers are there for Pip, not for readers.
  const flat = words.replace(/\[Sticky note\] /g, '').replace(/\s+/g, ' ').trim();
  const at = Math.max(0, flat.toLowerCase().indexOf(query.toLowerCase()));
  const from = at <= 40 ? 0 : flat.indexOf(' ', at - 40) + 1 || at;
  const cut = flat.lastIndexOf(' ', from + 170);
  const to = from + 170 >= flat.length ? flat.length : cut > at + query.length ? cut : from + 170;
  return `${from ? '…' : ''}${flat.slice(Math.min(from, at), to)}${to < flat.length ? '…' : ''}`;
}
