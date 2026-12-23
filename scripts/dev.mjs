/**
 * Starts the server and the app together: `npm run dev`.
 * Everything after `--` goes to Expo, for example `npm run dev -- --web`.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import readline from 'node:readline';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
/** The start file of a command line tool. Running it with Node directly works the same on every system. */
const tool = (pkg, bin) => {
  const manifest = require.resolve(`${pkg}/package.json`);
  const { bin: bins } = require(manifest);
  return path.join(path.dirname(manifest), typeof bins === 'string' ? bins : bins[bin]);
};

const settings = existsSync(path.join(root, '.env')) ? ['--env-file=../../.env'] : [];
const server = spawn(process.execPath, [tool('tsx', 'tsx'), 'watch', '--clear-screen=false', ...settings, 'src/index.ts'], {
  cwd: path.join(root, 'apps/server'),
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, NODE_NO_WARNINGS: '1' },
});
for (const stream of [server.stdout, server.stderr]) {
  readline.createInterface({ input: stream }).on('line', (line) => console.log(`\x1b[32mserver\x1b[0m │ ${line}`));
}

// Expo keeps the terminal, for its QR code and its keys.
const app = spawn(process.execPath, [tool('expo', 'expo'), 'start', ...process.argv.slice(2)], { cwd: path.join(root, 'apps/mobile'), stdio: 'inherit' });

let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  server.kill();
  app.kill();
  process.exitCode = code;
};
app.on('exit', (code) => stop(code ?? 0));
server.on('exit', (code) => {
  if (!stopping) console.error('The server has stopped.');
  stop(code ?? 1);
});
// Ctrl+C reaches all three processes, so the other two normally stop by themselves.
process.on('SIGINT', () => void setTimeout(() => stop(0), 2000));
process.on('SIGTERM', () => stop(0));
