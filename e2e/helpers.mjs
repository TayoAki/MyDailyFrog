/** Drives the app in real browsers, the way people use it. Started by run.mjs, which also starts the servers. */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, test } from 'node:test';

// `require` also finds a Playwright that is installed for the whole machine.
const { chromium } = createRequire(import.meta.url)('playwright');

export const APP = process.env.E2E_URL;
/** A second server, to connect to as "your own server". */
export const OWN = { url: process.env.E2E_OWN_URL, token: process.env.E2E_OWN_TOKEN };
export const OUTPUT = path.join(import.meta.dirname, 'output');
if (!APP) throw new Error('Start the browser tests with "npm run e2e".');

export const PHONE = { width: 390, height: 844, touch: true };
export const TABLET = { width: 1180, height: 820, touch: true };

export const PAGE_W = 1190;

const browsers = new Map();
/** One browser per set of switches, shared by all tests of a file. */
function browser(args = []) {
  const key = args.join(' ');
  if (!browsers.has(key)) browsers.set(key, chromium.launch({ args }));
  return browsers.get(key);
}
after(async () => {
  for (const b of browsers.values()) await (await b).close();
});

/** Asks again until there is an answer. */
export async function until(ask, what, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const answer = await ask();
    if (answer) return answer;
    if (Date.now() > end) assert.fail(`Waited ${ms / 1000} s for: ${what}`);
    await new Promise((r) => setTimeout(r, 120));
  }
}

/** Everyone comes from an address of their own, because sign-in codes are limited per address. */
const address = () => `10.${Array.from(randomBytes(3)).join('.')}`;

export async function call(token, method, at, json, base = APP) {
  const res = await fetch(`${base}/api${at}`, {
    method,
    headers: { 'X-Forwarded-For': address(), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(json) : undefined,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${at} answered ${res.status}: ${JSON.stringify(body)}`);
  return body;
}

/** Someone with a browser of their own. The clock in it starts at `now`, and `email` is for a second device of the same person. */
export async function open(name, { width = 1440, height = 960, touch = false, args, now, email = `${name}-${randomUUID().slice(0, 8)}@example.com`, ...context } = {}) {
  const own = await (await browser(args)).newContext({
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch,
    locale: 'en-US',
    timezoneId: 'America/New_York',
    acceptDownloads: true,
    extraHTTPHeaders: { 'X-Forwarded-For': address() },
    ...context,
  });
  if (now) await own.clock.install({ time: new Date(now) });
  const page = await own.newPage();
  page.setDefaultTimeout(10_000);
  const problems = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text().slice(0, 300)));
  page.on('pageerror', (e) => problems.push(`Crash: ${e.stack ?? e.message}`.slice(0, 600)));
  const cdp = await own.newCDPSession(page);

  const token = () => page.evaluate(() => localStorage.getItem('frog.token'));
  return {
    email,
    page,
    context: own,
    problems,
    token,
    call: async (method, at, json) => call(await token(), method, at, json),
    button: (name, exact = typeof name === 'string') => page.getByRole('button', { name, exact }).first(),
    item: (name, exact = typeof name === 'string') => page.getByRole('menuitem', { name, exact }).or(page.getByRole('menuitemradio', { name, exact })).first(),
    /** Signs in with the code that the app shows as long as the server cannot send email. */
    async signIn(at = '/') {
      if (at) await page.goto(APP + at);
      await page.getByPlaceholder('Email address').fill(email);
      await page.keyboard.press('Enter');
      const code = (await page.getByText(/Your code is \d{6}/).innerText()).match(/\d{6}/)[0];
      await page.getByPlaceholder('6-digit code').fill(code);
      await until(token, 'being signed in');
    },
    /** Opens a notebook and waits until its paper is there. */
    async visit(id) {
      await page.goto(`${APP}/n/${id}`);
      await page.getByTestId('paper').waitFor();
      await this.settled();
    },
    /** Waits until the paper has stopped moving. */
    async settled() {
      let before = '';
      await until(async () => {
        const now = JSON.stringify(await page.locator('[data-testid=paper] svg').first().boundingBox());
        const same = now === before;
        before = now;
        return same;
      }, 'the paper to stand still');
    },
    /** Turns a place on the page into one on the screen. */
    async at(...points) {
      const box = await page.locator('[data-testid=paper] svg').first().boundingBox();
      const places = points.map(([x, y]) => [box.x + (x * box.width) / PAGE_W, box.y + (y * box.width) / PAGE_W]);
      return points.length === 1 ? places[0] : places;
    },
    /** Draws a line with the mouse, through places on the page. */
    async drag(...points) {
      const [first, ...rest] = await this.at(...points, points.at(-1));
      await page.mouse.move(...first);
      await page.mouse.down();
      for (const p of rest) await page.mouse.move(...p, { steps: 5 });
      await page.mouse.up();
    },
    /** Moves one or more fingers over the screen. */
    async fingers(...frames) {
      const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id, force: 0.5 })) });
      await send('touchStart', frames[0]);
      for (const f of frames.slice(1)) {
        await send('touchMove', f);
        await page.waitForTimeout(12);
      }
      await send('touchEnd', []);
    },
    /** What the server knows about a notebook, once it says what the test waits for. */
    async stored(id, ready = () => true, what = 'the server to have the changes') {
      return until(async () => {
        const { pages, elements } = await call(await token(), 'GET', `/notebooks/${id}/changes?since=0`);
        const book = { pages: pages.filter((p) => !p.deleted).sort((a, b) => a.order - b.order), elements: elements.filter((e) => !e.deleted) };
        return ready(book) && book;
      }, what);
    },
    close: () => own.close(),
  };
}

/** A test with people in it. Everyone's console has to stay clean, and a failure leaves a picture behind. */
export function scenario(name, run, { allow = /(?!)/ } = {}) {
  test(name, { timeout: 90_000 }, async () => {
    const people = [];
    const join = async (who, options) => {
      const person = await open(who, options);
      people.push(person);
      return person;
    };
    try {
      await run(join);
      for (const p of people) assert.deepEqual(p.problems.filter((text) => !allow.test(text)), [], 'the browser console is clean');
    } catch (error) {
      fs.mkdirSync(OUTPUT, { recursive: true });
      for (const [i, p] of people.entries()) await p.page.screenshot({ path: path.join(OUTPUT, `${name.replace(/\W+/g, '-')}-${i + 1}.png`) }).catch(() => {});
      throw error;
    } finally {
      for (const p of people) await p.close();
    }
  });
}

/** Makes a notebook without the app, so that a test can start where it gets interesting. */
export async function notebook(token, title, pages = [{ title: 'Leaves' }]) {
  const id = randomUUID();
  const content = pages.map(({ elements = [], ...p }, i) => {
    const page = { id: randomUUID(), title: '', template: 'dots', order: i + 1, createdAt: 1, updatedAt: 1, ...p };
    return { page, elements: elements.map((el, z) => ({ id: randomUUID(), pageId: page.id, z: z + 1, updatedAt: 1, ...el })) };
  });
  await call(token, 'POST', '/notebooks', { id, title, cover: { art: 'petals', turn: 0 }, content });
  return { id, pages: content.map((c) => c.page) };
}

export const words = (text, over = {}) => ({ type: 'text', x: 240, y: 100, w: 420, h: 42, text, font: 'hand', size: 29, weight: 700, color: '#193a30', auto: true, ...over });
