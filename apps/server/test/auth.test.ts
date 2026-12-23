import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { boot, fake, type Harness } from './helpers';

describe('signing in by email', () => {
  let h: Harness;
  before(async () => void (h = await boot({ OWNER_ACCESS_TOKEN: 'a-long-owner-token-for-tests', OWNER_EMAIL: 'Me@Home.org' })));
  after(() => h.close());

  it('opens an account with the starter notebook', async () => {
    const token = await h.signIn('ana.ivanova@example.com');
    const me = await h.call('GET', '/api/me', { token });
    assert.equal(me.body.user.name, 'Ana Ivanova');
    const { body } = await h.call('GET', '/api/notebooks', { token });
    assert.deepEqual(body.notebooks.map((n: { title: string; pageCount: number }) => [n.title, n.pageCount]), [['Plant biology', 4]]);
  });

  it('accepts a code once, and gives up after too many wrong tries', async () => {
    const email = 'codes@example.com';
    const verify = (code: string) => h.call('POST', '/api/auth/email/verify', { json: { email, code } });
    const first = (await h.call('POST', '/api/auth/email', { json: { email } })).body.devCode;
    assert.equal((await verify(first)).status, 200);
    assert.equal((await verify(first)).body.error.code, 'code_expired');

    const second = (await h.call('POST', '/api/auth/email', { json: { email } })).body.devCode;
    const wrong = second === '000000' ? '111111' : '000000';
    for (let i = 0; i < 6; i++) assert.equal((await verify(wrong)).body.error.code, 'code_wrong');
    assert.equal((await verify(second)).body.error.code, 'code_expired');
  });

  it('refuses addresses that are not addresses', async () => {
    for (const email of ['frog', 'a@b', '"<script>"@x.com', 'a b@example.com']) assert.equal((await h.call('POST', '/api/auth/email', { json: { email } })).status, 400, email);
  });

  it('ends the session when signing out', async () => {
    const token = await h.signIn('bye@example.com');
    await h.call('POST', '/api/auth/signout', { token });
    assert.equal((await h.call('GET', '/api/me', { token })).status, 401);
  });

  it('lets the owner connect with the token from the settings', async () => {
    const me = await h.call('GET', '/api/me', { token: 'a-long-owner-token-for-tests' });
    assert.equal(me.body.user.email, 'me@home.org');
    assert.equal((await h.call('GET', '/api/me', { token: 'a-long-owner-token-for-test5' })).status, 401);
  });

  it('deletes an account and everything in it', async () => {
    const token = await h.signIn('gone@example.com');
    assert.equal((await h.call('DELETE', '/api/me', { token, json: { email: 'other@example.com' } })).status, 400);
    assert.equal((await h.call('DELETE', '/api/me', { token, json: { email: 'gone@example.com' } })).status, 200);
    assert.equal((await h.call('GET', '/api/me', { token })).status, 401);
    assert.equal(h.services.store.userByEmail('gone@example.com'), undefined);
  });
});

describe('a closed or unfinished server', () => {
  it('only lets in people who were invited', async () => {
    const h = await boot({ SIGNUPS: 'closed', OWNER_EMAIL: 'boss@example.com' });
    const ask = (email: string) => h.call('POST', '/api/auth/email', { json: { email } });
    assert.equal((await ask('stranger@example.com')).body.error.code, 'signups_closed');
    const token = await h.signIn('boss@example.com');
    const id = (await h.call('GET', '/api/notebooks', { token })).body.notebooks[0].id;
    await h.call('PUT', `/api/notebooks/${id}/people`, { token, json: { email: 'friend@example.com', role: 'viewer' } });
    assert.equal((await ask('friend@example.com')).status, 200);
    await h.close();
  });

  it('never shows a code in production', async () => {
    const h = await boot({ NODE_ENV: 'production' });
    const res = await h.call('POST', '/api/auth/email', { json: { email: 'a@example.com' } });
    assert.equal(res.status, 503);
    assert.equal(res.body.devCode, undefined);
    await h.close();
  });
});

describe('signing in with Google', () => {
  let h: Harness;
  let google: Awaited<ReturnType<typeof fake>>;
  let verified = true;
  before(async () => {
    google = await fake((req, body, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/token') {
        const ok = new URLSearchParams(String(body)).get('code') === 'good';
        res.end(JSON.stringify(ok ? { access_token: 'at' } : { error: 'invalid_grant' }));
      } else {
        res.end(JSON.stringify({ email: 'Gina@Gmail.com', email_verified: verified, name: 'Gina Frog' }));
      }
    });
    h = await boot({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_AUTH_URL: `${google.url}/auth`, GOOGLE_TOKEN_URL: `${google.url}/token`, GOOGLE_USER_URL: `${google.url}/me` });
  });
  after(async () => {
    await h.close();
    google.close();
  });

  const begin = async (redirect: string) => {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const res = await h.call('GET', `/api/auth/google?redirect=${encodeURIComponent(redirect)}&challenge=${challenge}`);
    const state = res.status === 302 ? new URL(res.headers.get('location')!).searchParams.get('state')! : '';
    return { res, state, verifier };
  };
  const back = async (state: string, code = 'good') => new URL((await h.call('GET', `/api/auth/google/callback?state=${state}&code=${code}`)).headers.get('location')!);

  it('signs in once, and only on the device that started', async () => {
    const { state, verifier } = await begin('mydailyfrog://auth/callback');
    const url = await back(state);
    assert.equal(url.protocol, 'mydailyfrog:');
    const code = url.searchParams.get('code');
    const stolen = await h.call('POST', '/api/auth/google/finish', { json: { code, verifier: randomBytes(32).toString('base64url') } });
    assert.equal(stolen.status, 400);

    const again = await begin('http://localhost:8081/auth/callback');
    const fresh = (await back(again.state)).searchParams.get('code');
    const done = await h.call('POST', '/api/auth/google/finish', { json: { code: fresh, verifier: again.verifier } });
    assert.equal(done.body.user.email, 'gina@gmail.com');
    assert.equal(done.body.user.name, 'Gina Frog');
    assert.equal((await h.call('POST', '/api/auth/google/finish', { json: { code: fresh, verifier: again.verifier } })).status, 400);
    assert.notEqual(verifier, again.verifier);
  });

  it('does not send people to other sites', async () => {
    for (const evil of ['https://evil.example/cb', 'javascript:alert(1)', 'http://localhost.evil.example/']) assert.equal((await begin(evil)).res.status, 400, evil);
  });

  it('explains what went wrong', async () => {
    assert.equal((await back((await begin('mydailyfrog://auth/callback')).state, 'bad')).searchParams.get('error'), 'failed');
    verified = false;
    assert.equal((await back((await begin('mydailyfrog://auth/callback')).state)).searchParams.get('error'), 'unverified');
    verified = true;
    assert.equal((await h.call('GET', '/api/auth/google/callback?state=made-up&code=good')).status, 400);
  });
});
