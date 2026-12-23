import fs from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { newId, type ChatEvent, type Op, type Page, type PageElement, type TextElement } from '@frog/core';
import { readEnv } from '../src/env';
import { startServer, type Running } from '../src/server';

export type Body = NonNullable<RequestInit['body']>;

export interface Reply {
  status: number;
  // Tests look into many different answers, so this stays loose.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  headers: Headers;
}

export interface Harness extends Running {
  call(method: string, path: string, options?: { token?: string; link?: string; json?: unknown; body?: Body; type?: string; headers?: Record<string, string> }): Promise<Reply>;
  signIn(email: string): Promise<string>;
}

/** Everyone signs in from an address of their own, because sign-in codes are limited per address. */
let people = 0;
const address = () => `10.0.${people >> 8}.${people++ & 255}`;

export async function boot(vars: Record<string, string> = {}): Promise<Harness> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frog-test-'));
  const running = await startServer(readEnv({ PORT: '0', DATA_DIR: dir, WEB_DIR: path.join(dir, 'web'), TRUST_PROXY: '1', ...vars }));
  const call: Harness['call'] = async (method, at, o = {}) => {
    const res = await fetch(running.url + at, {
      method,
      redirect: 'manual',
      headers: {
        ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}),
        ...(o.link ? { 'X-Notebook-Link': o.link } : {}),
        ...(o.json !== undefined ? { 'Content-Type': 'application/json' } : o.type ? { 'Content-Type': o.type } : {}),
        ...o.headers,
      },
      body: o.json !== undefined ? JSON.stringify(o.json) : o.body,
    });
    const type = res.headers.get('content-type') ?? '';
    const body = type.includes('application/json') ? await res.json() : type.startsWith('text/') || type.includes('ndjson') ? await res.text() : new Uint8Array(await res.arrayBuffer());
    return { status: res.status, body, headers: res.headers };
  };
  return {
    ...running,
    call,
    async signIn(email) {
      const headers = { 'X-Forwarded-For': address() };
      const { body } = await call('POST', '/api/auth/email', { headers, json: { email } });
      const reply = await call('POST', '/api/auth/email/verify', { headers, json: { email, code: body.devCode } });
      if (reply.status !== 200) throw new Error(`${email} could not sign in: ${JSON.stringify([body, reply.body])}`);
      return reply.body.token as string;
    },
    async close() {
      await running.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function fake(handler: (req: IncomingMessage, body: Buffer, res: ServerResponse) => void | Promise<void>): Promise<{ url: string; close(): void }> {
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    await handler(req, Buffer.concat(chunks), res);
  });
  await new Promise<void>((r) => server.listen(0, r));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

type Block = Record<string, unknown> & { type: string };

/** Writes a Claude answer the way the real API streams it. */
export function streamAnswer(res: ServerResponse, content: Block[], stop: string): void {
  const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  content.forEach((block, index) => {
    if (block.type === 'text') {
      const { text, citations, ...rest } = block as { text: string; citations?: object[] } & Block;
      send('content_block_start', { index, content_block: { ...rest, text: '' } });
      for (const citation of citations ?? []) send('content_block_delta', { index, delta: { type: 'citations_delta', citation } });
      for (const part of text.match(/.{1,12}/gs) ?? []) send('content_block_delta', { index, delta: { type: 'text_delta', text: part } });
    } else if (block.type === 'tool_use' || block.type === 'server_tool_use') {
      send('content_block_start', { index, content_block: { ...block, input: {} } });
      const json = typeof block.input === 'string' ? block.input : JSON.stringify(block.input);
      for (const part of json.match(/.{1,40}/gs) ?? []) send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: part } });
    } else {
      send('content_block_start', { index, content_block: block });
    }
    send('content_block_stop', { index });
  });
  send('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 9 } });
  send('message_stop', {});
  res.end();
}

export const events = (ndjson: string): ChatEvent[] =>
  ndjson
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as ChatEvent);

export const page = (over: Partial<Page> = {}): Page => ({ id: newId(), title: 'Page', template: 'blank', order: 1, createdAt: Date.now(), updatedAt: Date.now(), ...over });

export const words = (pageId: string, text: string, over: Partial<TextElement> = {}): TextElement => ({
  id: newId(),
  pageId,
  type: 'text',
  text,
  x: 100,
  y: 100,
  w: 400,
  h: 40,
  z: 1,
  font: 'hand',
  size: 29,
  weight: 400,
  color: '#193a30',
  updatedAt: Date.now(),
  ...over,
});

export const put = (element: PageElement): Op => ({ op: 'element', element });

export async function newNotebook(h: Harness, token: string, title = 'Ponds'): Promise<{ id: string; page: Page }> {
  const p = page();
  const { body } = await h.call('POST', '/api/notebooks', {
    token,
    json: { id: newId(), title, cover: { art: 'petals', turn: 0 }, content: [{ page: p, elements: [words(p.id, 'Frogs breathe through their skin')] }] },
  });
  return { id: body.notebook.id, page: p };
}

/** The smallest valid PNG: one clear pixel. */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** Silence as a 16 kHz mono WAV. */
export function wav(seconds: number): Uint8Array<ArrayBuffer> {
  const size = Math.round(seconds * 32_000);
  const b = Buffer.alloc(44 + size);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + size, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16_000, 24);
  b.writeUInt32LE(32_000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(size, 40);
  return new Uint8Array(b);
}
