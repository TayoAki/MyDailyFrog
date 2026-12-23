import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

/** Each entry upgrades the database by one version. Never edit one that has shipped. */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE sessions (
    hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    label TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    used_at INTEGER NOT NULL,
    expires_at INTEGER
  ) STRICT;
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE login_codes (
    email TEXT PRIMARY KEY,
    hash TEXT NOT NULL,
    attempts INTEGER NOT NULL,
    sent_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE google_logins (
    hash TEXT PRIMARY KEY,
    challenge TEXT NOT NULL,
    redirect TEXT NOT NULL,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE notebooks (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    cover TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    meta_at INTEGER NOT NULL,
    rev INTEGER NOT NULL,
    trashed_at INTEGER,
    link_token TEXT UNIQUE,
    link_access TEXT NOT NULL DEFAULT 'off'
  ) STRICT;
  CREATE INDEX notebooks_owner ON notebooks(owner_id);

  CREATE TABLE members (
    notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (notebook_id, email)
  ) STRICT;
  CREATE INDEX members_email ON members(email);

  CREATE TABLE favorites (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, notebook_id)
  ) STRICT;

  CREATE TABLE pages (
    notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    title TEXT NOT NULL,
    template TEXT NOT NULL,
    position REAL NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    rev INTEGER NOT NULL,
    words TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (notebook_id, id)
  ) STRICT;
  CREATE INDEX pages_rev ON pages(notebook_id, rev);

  CREATE TABLE elements (
    notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    page_id TEXT NOT NULL,
    data TEXT,
    updated_at INTEGER NOT NULL,
    rev INTEGER NOT NULL,
    PRIMARY KEY (notebook_id, id)
  ) STRICT;
  CREATE INDEX elements_rev ON elements(notebook_id, rev);
  CREATE INDEX elements_page ON elements(notebook_id, page_id);

  CREATE TABLE files (
    id TEXT PRIMARY KEY,
    notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX files_notebook ON files(notebook_id);

  CREATE TABLE voice_notes (
    id TEXT PRIMARY KEY,
    notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    page_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    language TEXT NOT NULL,
    seconds REAL NOT NULL,
    lines TEXT NOT NULL,
    chunks INTEGER NOT NULL,
    finished INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX voice_notebook ON voice_notes(notebook_id);

  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX messages_chat ON messages(notebook_id, user_id, created_at);

  CREATE TABLE schedules (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    next_run_at INTEGER,
    last_run_at INTEGER,
    last_error TEXT,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX schedules_due ON schedules(enabled, next_run_at);

  CREATE TABLE notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    notebook_id TEXT,
    page_id TEXT,
    created_at INTEGER NOT NULL,
    read_at INTEGER
  ) STRICT;
  CREATE INDEX notifications_user ON notifications(user_id, created_at);

  CREATE TABLE push_tokens (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE usage (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount REAL NOT NULL,
    PRIMARY KEY (user_id, day, kind)
  ) STRICT;
  `,
  `
  ALTER TABLE users ADD COLUMN plan_rev INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN plan_notebook TEXT;

  CREATE TABLE plan_items (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    data TEXT,
    updated_at INTEGER NOT NULL,
    rev INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
  ) STRICT;
  CREATE INDEX plan_items_rev ON plan_items(user_id, rev);

  -- Messages and files without a notebook belong to the planner.
  CREATE TABLE messages_2 (
    id TEXT PRIMARY KEY,
    notebook_id TEXT REFERENCES notebooks(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  INSERT INTO messages_2 (id, notebook_id, user_id, data, created_at) SELECT id, notebook_id, user_id, data, created_at FROM messages ORDER BY rowid;
  DROP TABLE messages;
  ALTER TABLE messages_2 RENAME TO messages;
  CREATE INDEX messages_chat ON messages(user_id, notebook_id, created_at);

  CREATE TABLE files_2 (
    id TEXT PRIMARY KEY,
    notebook_id TEXT REFERENCES notebooks(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  INSERT INTO files_2 (id, notebook_id, mime, size, created_at) SELECT id, notebook_id, mime, size, created_at FROM files;
  DROP TABLE files;
  ALTER TABLE files_2 RENAME TO files;
  CREATE INDEX files_notebook ON files(notebook_id);
  CREATE INDEX files_planner ON files(user_id) WHERE user_id IS NOT NULL;
  `,
];

type Row = Record<string, unknown>;

export class Db {
  private raw: DatabaseSync;
  private cache = new Map<string, StatementSync>();
  private depth = 0;

  constructor(file: string) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.raw = new DatabaseSync(file);
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    const version = (this.raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    for (let v = version; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.raw.exec(MIGRATIONS[v]!);
        this.raw.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  private statement(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.raw.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }

  all<T = Row>(sql: string, ...args: SQLInputValue[]): T[] {
    return this.statement(sql).all(...args) as T[];
  }

  get<T = Row>(sql: string, ...args: SQLInputValue[]): T | undefined {
    return this.statement(sql).get(...args) as T | undefined;
  }

  /** Returns how many rows changed. */
  run(sql: string, ...args: SQLInputValue[]): number {
    return Number(this.statement(sql).run(...args).changes);
  }

  /** Runs `work` as one unit: either all of its writes happen or none do. */
  tx<T>(work: () => T): T {
    if (this.depth) return work();
    this.raw.exec('BEGIN IMMEDIATE');
    this.depth++;
    try {
      const result = work();
      this.raw.exec('COMMIT');
      return result;
    } catch (error) {
      this.raw.exec('ROLLBACK');
      throw error;
    } finally {
      this.depth--;
    }
  }

  close(): void {
    this.raw.close();
  }
}
