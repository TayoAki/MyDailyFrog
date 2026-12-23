import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { readEnv } from '../src/env';

const root = path.resolve(import.meta.dirname, '../../..');

test('notebooks are kept where they survive', () => {
  assert.equal(readEnv({}).dataDir, path.join(root, 'data'));
  assert.equal(readEnv({ DATA_DIR: '/srv/frog' }).dataDir, '/srv/frog');

  const railway = { RAILWAY_PUBLIC_DOMAIN: 'frog.up.railway.app', DATA_DIR: '/data' };
  assert.equal(readEnv(railway).volatile, true);
  for (const [volume, dataDir] of [['/data', '/data'], ['/mnt/frog', '/mnt/frog'], ['/dat', '/dat'], ['/', '/data']] as const) {
    const env = readEnv({ ...railway, RAILWAY_VOLUME_MOUNT_PATH: volume });
    assert.equal(env.dataDir, dataDir, volume);
    assert.equal(env.volatile, false);
  }
});

test('one key is enough for Pip and voice notes', () => {
  const none = readEnv({});
  assert.equal(none.ai.provider, null);
  assert.equal(none.transcribe.ready, false);

  const router = readEnv({ OPENROUTER_API_KEY: 'k' });
  assert.equal(router.ai.provider, 'openrouter');
  assert.equal(router.transcribe.ready, true);

  const both = readEnv({ ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o' });
  assert.equal(both.ai.provider, 'anthropic');
  assert.equal(new URL(both.transcribe.baseUrl).hostname, 'api.openai.com');

  assert.throws(() => readEnv({ PIP_PROVIDER: 'somebody' }), /PIP_PROVIDER/);
  assert.throws(() => readEnv({ PORT: 'a lot' }), /PORT/);
});
