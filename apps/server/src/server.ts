import type { Server } from 'node:http';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import { createApp } from './app';
import { createToken, findCaller } from './auth';
import type { Services } from './context';
import { Db } from './db';
import type { Env } from './env';
import { RateLimiter } from './limits';
import { Live } from './live';
import { Mailer } from './mail';
import { Pip } from './pip';
import { Planner } from './planner';
import { Scheduler } from './schedules';
import { Store } from './store';
import { hash } from './tokens';
import { Transcriber } from './voice';

export function createServices(env: Env): Services {
  const db = new Db(path.join(env.dataDir, 'frog.db'));
  const live = new Live();
  return { env, db, live, store: new Store(db, env, live), planner: new Planner(db, live), mailer: new Mailer(env), limiter: new RateLimiter(), pip: new Pip(env), transcriber: new Transcriber(env) };
}

/** Lets someone connect the app to their own server with an address and a token, without setting up email. */
export function ensureOwner(s: Services): void {
  if (!s.env.ownerToken) return;
  if (s.env.ownerToken.length < 20) throw new Error('OWNER_ACCESS_TOKEN must be at least 20 characters. Make one with: openssl rand -base64 32');
  const email = s.env.ownerEmail ?? 'owner@my-daily-frog.local';
  s.env.ownerEmail = email;
  const { user } = s.store.ensureUser(email);
  s.db.run("DELETE FROM sessions WHERE user_id = ? AND label = 'OWNER_ACCESS_TOKEN' AND hash <> ?", user.id, hash(s.env.ownerToken));
  createToken(s, user.id, 'access', 'OWNER_ACCESS_TOKEN', s.env.ownerToken);
}

const hello = z.object({ type: z.literal('hello'), token: z.string().max(200).nullish(), link: z.string().max(200).nullish() });
const watch = z.object({ type: z.literal('watch'), ids: z.array(z.string().max(64)).max(200) });

/** The first message says who is calling, because a socket address can end up in logs. */
function attachLive(server: Server, s: Services): WebSocketServer {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const alive = new WeakSet<WebSocket>();

  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://localhost').pathname !== '/api/live') return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws));
  });

  sockets.on('connection', (ws: WebSocket) => {
    let listener: ReturnType<Live['add']> | null = null;
    const late = setTimeout(() => ws.close(4001, 'No hello'), 10_000);
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => clearTimeout(late));
    ws.on('message', (raw) => {
      let message: unknown;
      try {
        message = JSON.parse(String(raw));
      } catch {
        return ws.close(4000, 'Not JSON');
      }
      if (!listener) {
        const first = hello.safeParse(message);
        if (!first.success) return ws.close(4000, 'Say hello first');
        const { user } = findCaller(s, first.data.token ?? undefined);
        if (first.data.token && !user) return ws.close(4001, 'Signed out');
        clearTimeout(late);
        listener = s.live.add(ws, user?.id ?? null, first.data.link ?? null);
        ws.send(JSON.stringify({ type: 'ready' }));
        return;
      }
      const next = watch.safeParse(message);
      if (!next.success) return;
      const caller = { user: listener.userId ? (s.store.user(listener.userId) ?? null) : null, link: listener.link };
      listener.notebooks = new Set(next.data.ids.filter((id) => s.store.role(id, caller)));
    });
  });

  const beat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!alive.has(ws)) ws.terminate();
      else {
        alive.delete(ws);
        ws.ping();
      }
    }
  }, 30_000);
  sockets.on('close', () => clearInterval(beat));
  return sockets;
}

export interface Running {
  port: number;
  url: string;
  services: Services;
  scheduler: Scheduler;
  close(): Promise<void>;
}

export async function startServer(env: Env): Promise<Running> {
  const services = createServices(env);
  ensureOwner(services);
  const scheduler = new Scheduler(services);
  const app = createApp(services, scheduler);
  const server = await new Promise<Server>((resolve, reject) => {
    const s = serve({ fetch: app.fetch, port: env.port }, () => resolve(s as Server));
    s.on('error', reject);
  });
  const sockets = attachLive(server, services);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : env.port;

  const housekeeping = setInterval(() => {
    services.store.emptyOldTrash();
    services.db.run('DELETE FROM login_codes WHERE expires_at < ?', Date.now());
    services.db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  }, 3_600_000);

  return {
    port,
    url: `http://localhost:${port}`,
    services,
    scheduler,
    async close() {
      clearInterval(housekeeping);
      scheduler.stop();
      services.live.close();
      sockets.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      services.db.close();
    },
  };
}
