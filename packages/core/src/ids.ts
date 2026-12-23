const ALPHABET = '0123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';

type Fill = (bytes: Uint8Array) => Uint8Array;

let fill: Fill | null = null;

/** Phones have no global crypto, so the app passes in expo-crypto at start. */
export function setRandomSource(source: Fill): void {
  fill = source;
}

function randomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  if (fill) return fill(bytes);
  const c = (globalThis as { crypto?: { getRandomValues?: Fill } }).crypto;
  if (!c?.getRandomValues) throw new Error('No secure random source. Call setRandomSource first.');
  return c.getRandomValues(bytes);
}

/** A random id. 22 characters carry about 128 bits, enough to be unguessable. */
export function newId(length = 22): string {
  let out = '';
  const limit = 256 - (256 % ALPHABET.length);
  while (out.length < length) {
    for (const b of randomBytes(length)) {
      if (b < limit && out.length < length) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

export function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9A-Za-z_-]{6,64}$/.test(value);
}
