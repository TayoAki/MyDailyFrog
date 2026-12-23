import type { Id, LiveEvent } from '@frog/core';
import { AppState } from 'react-native';
import type { Remote } from './api';

/** A connection that tells this device when something changed elsewhere. */
export class Live {
  private ws: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private stopped = false;
  private ids: Id[] = [];
  connected = false;

  constructor(
    private remote: Remote,
    private onEvent: (event: LiveEvent) => void,
    /** After a gap, anything may have changed. */
    private onReady: () => void,
  ) {
    this.connect();
  }

  private connect = (): void => {
    this.timer = null;
    if (this.stopped || AppState.currentState === 'background') return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${this.remote.base.replace(/^http/, 'ws')}/api/live`);
    } catch {
      this.later();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      // Android does not close a line before it is open. So one that was given up can still get through, and ends here.
      if (this.ws !== ws) ws.close();
      else ws.send(JSON.stringify({ type: 'hello', token: this.remote.token, link: this.remote.link ?? null }));
    };
    ws.onmessage = (message) => {
      if (this.ws !== ws) return;
      const event = JSON.parse(String(message.data)) as LiveEvent | { type: 'ready' };
      if (event.type !== 'ready') {
        this.onEvent(event);
        return;
      }
      this.connected = true;
      this.failures = 0;
      this.sendWatch();
      this.onReady();
    };
    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.connected = false;
      // 4001 means the token is no longer valid. Asking again would not help.
      if (event.code !== 4001) this.later();
    };
  };

  private later(): void {
    if (this.stopped || this.timer) return;
    const wait = Math.min(30_000, 1000 * 2 ** this.failures++);
    this.timer = setTimeout(this.connect, wait * (0.7 + Math.random() * 0.6));
  }

  private sendWatch(): void {
    if (this.connected) this.ws?.send(JSON.stringify({ type: 'watch', ids: this.ids }));
  }

  watch(ids: Id[]): void {
    this.ids = ids;
    this.sendWatch();
  }

  /** The app came back to the front. Or the device `moved` to another network, and nothing says that the line is dead. */
  wake(moved: boolean): void {
    if (this.stopped) return;
    this.failures = 0;
    if (this.ws && !moved) return;
    if (this.timer) clearTimeout(this.timer);
    this.hangUp();
    this.connect();
  }

  private hangUp(): void {
    const ws = this.ws;
    this.ws = null;
    this.connected = false;
    ws?.close();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.hangUp();
  }
}
