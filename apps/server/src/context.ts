import type { Context } from 'hono';
import type { Db } from './db';
import type { Env } from './env';
import { Refusal } from './http';
import type { RateLimiter } from './limits';
import type { Live } from './live';
import type { Mailer } from './mail';
import type { Pip } from './pip';
import type { Planner } from './planner';
import type { Caller, Store, User } from './store';
import type { Transcriber } from './voice';

export interface Services {
  env: Env;
  db: Db;
  store: Store;
  planner: Planner;
  live: Live;
  mailer: Mailer;
  limiter: RateLimiter;
  pip: Pip;
  transcriber: Transcriber;
}

export interface AppEnv {
  Variables: { caller: Caller; tokenHash: string | null; ip: string };
}

export type Ctx = Context<AppEnv>;

export function signedIn(c: Ctx): Caller & { user: User } {
  const caller = c.get('caller');
  if (!caller.user) throw new Refusal(401, 'Sign in to do that.', 'signed_out');
  return caller as Caller & { user: User };
}
