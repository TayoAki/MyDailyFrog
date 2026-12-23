import type { LiveEvent } from '@frog/core';
import type { WebSocket } from 'ws';

interface Listener {
  socket: WebSocket;
  userId: string | null;
  link: string | null;
  notebooks: Set<string>;
}

/** Keeps track of who has which notebook open and tells them when to pull. */
export class Live {
  private listeners = new Set<Listener>();

  add(socket: WebSocket, userId: string | null, link: string | null): Listener {
    const listener: Listener = { socket, userId, link, notebooks: new Set() };
    this.listeners.add(listener);
    socket.on('close', () => this.listeners.delete(listener));
    return listener;
  }

  private send(l: Listener, event: LiveEvent): void {
    if (l.socket.readyState === l.socket.OPEN) l.socket.send(JSON.stringify(event));
  }

  toNotebook(id: string, event: LiveEvent): void {
    for (const l of this.listeners) if (l.notebooks.has(id)) this.send(l, event);
  }

  toUser(userId: string, event: LiveEvent): void {
    for (const l of this.listeners) if (l.userId === userId) this.send(l, event);
  }

  /** Re-checks everyone who is watching a notebook after its sharing changed. */
  recheck(id: string, allowed: (userId: string | null, link: string | null) => boolean): void {
    for (const l of this.listeners) {
      if (l.notebooks.has(id) && !allowed(l.userId, l.link)) {
        l.notebooks.delete(id);
        this.send(l, { type: 'closed', id });
      }
    }
  }

  close(): void {
    for (const l of this.listeners) l.socket.close(1001);
    this.listeners.clear();
  }
}
