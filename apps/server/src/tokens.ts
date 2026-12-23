import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export type TokenKind = 'session' | 'access' | 'link';
const PREFIX: Record<TokenKind, string> = { session: 'mdf_s_', access: 'mdf_a_', link: 'mdf_l_' };

export function newToken(kind: TokenKind): string {
  return PREFIX[kind] + randomBytes(24).toString('base64url');
}

/** Only hashes are stored, so a copy of the database cannot be used to sign in. */
export function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function challengeFor(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}
