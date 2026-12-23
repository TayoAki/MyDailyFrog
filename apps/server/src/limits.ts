import { Refusal } from './http';
import type { Db } from './db';

/** A small in-memory limiter: at most `max` hits per `windowMs` for each key. */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  check(key: string, max: number, windowMs: number, message = 'Too many tries. Wait a minute, then try again.'): void {
    const now = Date.now();
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) throw new Refusal(429, message, 'too_many_requests');
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 20_000) {
      for (const [k, v] of this.hits) if (now - (v.at(-1) ?? 0) > windowMs) this.hits.delete(k);
    }
  }
}

export type UsageKind = 'messages' | 'voice';

const today = () => new Date().toISOString().slice(0, 10);

export function usedToday(db: Db, userId: string, kind: UsageKind): number {
  return db.get<{ amount: number }>('SELECT amount FROM usage WHERE user_id = ? AND day = ? AND kind = ?', userId, today(), kind)?.amount ?? 0;
}

export function addUsage(db: Db, userId: string, kind: UsageKind, amount: number): void {
  db.run(
    'INSERT INTO usage (user_id, day, kind, amount) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET amount = amount + excluded.amount',
    userId,
    today(),
    kind,
    amount,
  );
}
