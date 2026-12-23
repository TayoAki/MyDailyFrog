import fs from 'node:fs';
import path from 'node:path';
import type { ServerConfig } from '@frog/core';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import { getMimeType } from 'hono/utils/mime';
import { z } from 'zod';
import { authRoutes, identify } from './auth';
import { chatRoutes } from './chat';
import type { AppEnv, Services } from './context';
import { exportRoutes } from './export';
import { Refusal } from './http';
import { fileRoutes, notebookRoutes } from './notebooks';
import { plannerRoutes } from './planner';
import { scheduleRoutes, type Scheduler } from './schedules';
import { voiceRoutes } from './voice';

export const VERSION = '1.0.0';
const MB = 1024 ** 2;

export function createApp(s: Services, scheduler: Scheduler): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.onError((error, c) => {
    if (error instanceof Refusal) return c.json({ error: { code: error.code, message: error.message } }, error.status);
    if (error instanceof z.ZodError) return c.json({ error: { code: 'bad_request', message: error.issues[0]?.message ?? 'The request was not valid.' } }, 400);
    console.error(`${c.req.method} ${c.req.path}`, error);
    return c.json({ error: { code: 'failed', message: 'Something went wrong on our side. Try again.' } }, 500);
  });

  const tooBig = () => {
    throw new Refusal(413, `That is too big. Files can be up to ${s.env.maxFileMb} MB.`, 'too_big');
  };

  // Every request carries its own token and there are no cookies, so any site may call the API.
  app.use('/api/*', cors({ origin: '*', allowHeaders: ['Authorization', 'Content-Type', 'X-Notebook-Link'], exposeHeaders: ['Content-Disposition'], maxAge: 86_400 }));
  app.use('/files/*', cors({ origin: '*', allowHeaders: ['Range'], exposeHeaders: ['Content-Range', 'Content-Length'], maxAge: 86_400 }));
  app.use('/api/*', bodyLimit({ maxSize: Math.max(16, s.env.maxFileMb) * MB, onError: tooBig }));
  // Streamed answers have to arrive as they are written, so they are not compressed.
  const squash = compress();
  app.use('*', (c, next) => (c.req.path.endsWith('/chat') || c.req.path.startsWith('/files/') ? next() : squash(c, next)));

  app.get('/health', (c) => c.json({ ok: true, version: VERSION }));

  const api = new Hono<AppEnv>();
  api.use(identify(s));
  api.get('/config', (c) => {
    const config: ServerConfig = {
      name: 'My Daily Frog',
      version: VERSION,
      google: Boolean(s.env.google.clientId && s.env.google.clientSecret),
      email: s.mailer.ready || !s.env.production,
      pip: s.pip.ready,
      voice: s.transcriber.ready,
    };
    return c.json(config);
  });
  api.route('/', authRoutes(s));
  api.route('/', notebookRoutes(s));
  api.route('/', plannerRoutes(s));
  api.route('/', chatRoutes(s));
  api.route('/', voiceRoutes(s));
  api.route('/', scheduleRoutes(s, scheduler));
  api.route('/', exportRoutes(s));
  api.all('*', () => {
    throw new Refusal(404, 'This server does not have that. It may be an older version.', 'not_found');
  });
  app.route('/api', api);
  app.route('/', fileRoutes(s));

  serveWeb(app, s.env.webDir);
  return app;
}

/** The web version of the app is a folder of files. Any address that is not a file opens the app itself. */
function serveWeb(app: Hono<AppEnv>, dir: string): void {
  const shell = path.join(dir, 'index.html');
  app.get('*', (c) => {
    if (!fs.existsSync(shell)) return c.text('My Daily Frog is running. The web app has not been built yet: run "npm run build".', 404);
    let wanted: string;
    try {
      wanted = path.normalize(decodeURIComponent(c.req.path));
    } catch {
      wanted = '/';
    }
    const file = path.join(dir, wanted);
    const inside = file.startsWith(dir + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile();
    if (!inside && path.extname(wanted)) return c.notFound();
    const target = inside ? file : shell;
    c.header('X-Content-Type-Options', 'nosniff');
    // Share links have their key in the address, so it must never be passed on to other sites.
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Cache-Control', wanted.startsWith('/_expo/static/') || wanted.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (target === shell) {
      c.header('X-Frame-Options', 'DENY');
      c.header('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
    }
    return c.body(new Uint8Array(fs.readFileSync(target)), 200, { 'Content-Type': getMimeType(target) ?? 'application/octet-stream' });
  });
}
