/**
 * Tests the finished app from end to end: builds the web app and the server, starts them with an empty
 * database and a stand-in for the AI services, and uses them in a real browser.
 *
 *   npm run e2e                 everything
 *   npm run e2e -- pip share    only some files
 *   npm run e2e -- --no-build   with the last build
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { startStandIn } from './stand-in.mjs';

const root = path.resolve(import.meta.dirname, '..');
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const files = fs
  .readdirSync(import.meta.dirname)
  .filter((f) => f.endsWith('.test.mjs') && (!wanted.length || wanted.some((w) => f.startsWith(w))))
  .map((f) => path.join(import.meta.dirname, f));
if (!files.length) throw new Error(`No browser tests called ${wanted.join(', ')}.`);

const run = (command, args, env = {}) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
    child.on('close', (code) => resolve(code ?? 1));
  });

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

if (!process.argv.includes('--no-build') && (await run('npm', ['run', 'build'], { EXPO_NO_TELEMETRY: '1' }))) process.exit(1);

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'frog-e2e-'));
const servers = [];

async function serve(name, env) {
  const port = await freePort();
  const url = `http://localhost:${port}`;
  const log = fs.openSync(path.join(scratch, `${name}.log`), 'w');
  // Only what the server needs to run, so that keys on this computer are never used by a test.
  const { PATH, HOME, NODE_EXTRA_CA_CERTS } = process.env;
  const child = spawn(process.execPath, ['apps/server/dist/index.js'], {
    cwd: root,
    stdio: ['ignore', log, log],
    env: { PATH, HOME, NODE_EXTRA_CA_CERTS, PORT: String(port), PUBLIC_URL: url, TRUST_PROXY: '1', DATA_DIR: path.join(scratch, name), ...env },
  });
  servers.push(child);
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) break;
    if (await fetch(`${url}/api/config`).then((r) => r.ok, () => false)) return url;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`The server did not start:\n${fs.readFileSync(path.join(scratch, `${name}.log`), 'utf8')}`);
}

let code = 1;
const ai = await startStandIn(0, { pace: 6 });
try {
  const token = 'an-access-token-only-for-testing';
  const [url, own] = await Promise.all([
    serve('cloud', { PIP_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test', PIP_BASE_URL: ai.url, TRANSCRIBE_BASE_URL: ai.url }),
    serve('own', { OWNER_EMAIL: 'owner@example.com', OWNER_ACCESS_TOKEN: token }),
  ]);
  const at = Math.max(2, Math.min(files.length, Math.floor(os.availableParallelism() * 0.75)));
  code = await run(process.execPath, ['--test', '--test-reporter=spec', `--test-concurrency=${at}`, ...files], { E2E_URL: url, E2E_OWN_URL: own, E2E_OWN_TOKEN: token });
  if (code) console.log(`\nPictures of what went wrong are in e2e/output. What the server said:\n${fs.readFileSync(path.join(scratch, 'cloud.log'), 'utf8').split('\n').slice(-25).join('\n')}`);
} finally {
  ai.close();
  await Promise.all(servers.map((s) => new Promise((done) => (s.exitCode === null ? (s.once('close', done), s.kill()) : done()))));
  fs.rmSync(scratch, { recursive: true, force: true });
}
process.exit(code);
