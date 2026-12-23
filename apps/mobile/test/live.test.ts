import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { LiveEvent } from '@frog/core';
import { Live } from '../src/data/live';

/** A line to the server, as React Native has it on Android: before it is open, it cannot be closed, and sending fails. */
class Line {
  state: 'opening' | 'open' | 'closed' = 'opening';
  sent: unknown[] = [];
  onopen = () => {};
  onclose = (_: { code: number }) => {};
  onmessage = (_: { data: string }) => {};
  constructor() {
    lines.push(this);
  }
  send(data: string): void {
    if (this.state === 'opening') throw new Error('INVALID_STATE_ERR');
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    if (this.state === 'open') this.state = 'closed';
  }
  /** It got through, and the server knows who is there. */
  open(): void {
    this.state = 'open';
    this.onopen();
    this.say({ type: 'ready' });
  }
  say(event: LiveEvent | { type: 'ready' }): void {
    this.onmessage({ data: JSON.stringify(event) });
  }
}
let lines: Line[] = [];
let heard: string[] = [];
const real = globalThis.WebSocket;
before(() => void (globalThis.WebSocket = Line as unknown as typeof WebSocket));
after(() => void (globalThis.WebSocket = real));
beforeEach(() => {
  lines = [];
  heard = [];
});
const connect = () => {
  const live = new Live({ base: 'https://frog.example.com', token: 'ana' }, (event) => heard.push(event.type), () => heard.push('ready'));
  live.watch(['plants']);
  return live;
};
const HELLO = [
  { type: 'hello', token: 'ana', link: null },
  { type: 'watch', ids: ['plants'] },
];

describe('the line that brings live updates', () => {
  it('is only the newest one, when an older one gets through late', () => {
    const live = connect();
    live.wake(true); // The network is back, but the app was already trying.
    const [old, now] = lines as [Line, Line];
    old.open();
    assert.deepEqual([old.state, old.sent, heard], ['closed', [], []]);
    now.open();
    now.say({ type: 'shelf' });
    assert.deepEqual([now.state, now.sent, heard], ['open', HELLO, ['ready', 'shelf']]);
    live.stop();
  });

  it('does not come up anymore after somebody has signed out', () => {
    connect().stop();
    lines[0]!.open();
    assert.deepEqual([lines[0]!.state, lines[0]!.sent, heard], ['closed', [], []]);
  });

  it('is a new one after a change from Wi-Fi to mobile data, but stays when the app only comes back to the front', () => {
    const live = connect();
    lines[0]!.open();
    live.wake(false);
    assert.equal(lines.length, 1);
    live.wake(true);
    assert.deepEqual([lines.length, lines[0]!.state], [2, 'closed']);
    lines[1]!.open();
    assert.deepEqual(lines[1]!.sent, HELLO);
    live.stop();
  });
});
