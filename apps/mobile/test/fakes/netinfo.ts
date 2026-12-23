/** Stands in for the connection of the device. Nothing gets through without one. */
type State = { type: string; isConnected: boolean; details: { isConnectionExpensive: boolean } };
const listeners = new Set<(state: State) => void>();
let connected = true;
let type = 'wifi';
const state = (): State => ({ type: connected ? type : 'none', isConnected: connected, details: { isConnectionExpensive: false } });
const say = (): void => listeners.forEach((run) => run(state()));

export default {
  fetch: async () => state(),
  addEventListener(run: (state: State) => void) {
    listeners.add(run);
    run(state());
    return () => listeners.delete(run);
  },
};

/** For requests of other devices, which have a connection. */
export const online = globalThis.fetch;
let failing: Promise<void> | null = null;
globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
  if (connected) return online(...args);
  const given = new Promise<void>((resolve) => args[1]?.signal?.addEventListener('abort', () => resolve()));
  await Promise.race([failing, given]);
  throw new TypeError('Failed to fetch');
}) as typeof fetch;

const lines = new Set<WebSocket>();
/** Whether live updates get through. */
let live = true;
const Line = globalThis.WebSocket;
globalThis.WebSocket = class extends Line {
  constructor(url: string | URL) {
    // Nobody answers at this port.
    super(live ? url : 'ws://localhost:9');
    lines.add(this);
    this.addEventListener('close', () => lines.delete(this));
  }
  /** As on Android, where nothing happens before the line is open. */
  close(...args: Parameters<WebSocket['close']>) {
    if (this.readyState !== Line.CONNECTING) super.close(...args);
  }
};
/** How many lines to servers there are. Each of them would hear everything. */
export const lineCount = (): number => lines.size;

/** Takes the connection away. Requests that begin without one fail at once, or after `until`. */
export function lose(until: Promise<void> | null = null): void {
  connected = live = false;
  failing = until;
  for (const line of lines) Line.prototype.close.call(line);
  say();
}
/** It is back, and the system says so. Or `quietly`: only the server was gone, and live updates do not get through yet. */
export function regain(quietly = false): void {
  connected = true;
  live = !quietly;
  if (!quietly) say();
}
/** From Wi-Fi to mobile data. Nothing comes through the lines that were open anymore, and they do not close either. */
export function move(): void {
  for (const line of lines) line.onmessage = null;
  type = type === 'wifi' ? 'cellular' : 'wifi';
  say();
}
