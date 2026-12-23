import type { Me } from '@frog/core';
import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { signedIn, type AppEnv, type Ctx, type Services } from './context';
import { readJson, Refusal } from './http';
import { usedToday } from './limits';
import * as schema from './schemas';
import type { User } from './store';
import { challengeFor, hash, newCode, newToken, sameHash, type TokenKind } from './tokens';

const DAY = 86_400_000;
const SESSION_DAYS = 180;
const CODE_MINUTES = 10;

export const publicUser = (u: User) => ({ id: u.id, name: u.name, email: u.email });

export function createToken(s: Services, userId: string, kind: Extract<TokenKind, 'session' | 'access'>, label: string, value = newToken(kind)): string {
  const now = Date.now();
  s.db.run(
    'INSERT OR REPLACE INTO sessions (hash, user_id, kind, label, created_at, used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    hash(value),
    userId,
    kind,
    label,
    now,
    now,
    kind === 'session' ? now + SESSION_DAYS * DAY : null,
  );
  return value;
}

export function findCaller(s: Services, token: string | undefined): { user: User | null; tokenHash: string | null } {
  if (!token) return { user: null, tokenHash: null };
  const tokenHash = hash(token);
  const now = Date.now();
  const session = s.db.get<{ user_id: string; kind: string; used_at: number; expires_at: number | null }>('SELECT * FROM sessions WHERE hash = ?', tokenHash);
  if (!session || (session.expires_at !== null && session.expires_at < now)) return { user: null, tokenHash: null };
  if (now - session.used_at > 3_600_000) {
    s.db.run(
      'UPDATE sessions SET used_at = ?, expires_at = ? WHERE hash = ?',
      now,
      session.kind === 'session' ? now + SESSION_DAYS * DAY : null,
      tokenHash,
    );
  }
  return { user: s.store.user(session.user_id) ?? null, tokenHash };
}

function clientIp(c: Ctx, trustProxy: boolean): string {
  if (trustProxy) {
    // The last entry was added by our own proxy. Earlier ones can be made up by the client.
    const forwarded = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

export function identify(s: Services): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const bearer = c.req.header('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const link = c.req.header('x-notebook-link') ?? null;
    const { user, tokenHash } = findCaller(s, bearer);
    c.set('ip', clientIp(c, s.env.trustProxy));
    c.set('caller', { user, link });
    c.set('tokenHash', tokenHash);
    if (bearer && !user) throw new Refusal(401, 'Your session has ended. Sign in again.', 'signed_out');
    await next();
  };
}

/** Where Google sign-in may send people back to: this site, the app, or a dev server. */
function safeRedirect(s: Services, value: string): boolean {
  if (/^mydailyfrog:\/\//.test(value)) return true;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.origin === new URL(s.env.publicUrl).origin) return true;
  if (s.env.production) return false;
  return url.protocol === 'exp:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
}

export function authRoutes(s: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post('/auth/email', async (c) => {
    const { email } = await readJson(c, z.object({ email: schema.email }));
    s.limiter.check(`code:ip:${c.get('ip')}`, 20, 3_600_000);
    s.limiter.check(`code:${email}`, 5, 900_000, 'We sent several codes already. Check your inbox, or try again in 15 minutes.');
    const known = s.store.userByEmail(email) || s.db.get('SELECT 1 FROM members WHERE email = ?', email) || email === s.env.ownerEmail;
    if (s.env.signups === 'closed' && !known) {
      throw new Refusal(403, 'This server is not open for new accounts. Ask its owner for an invitation.', 'signups_closed');
    }
    const code = newCode();
    const now = Date.now();
    s.db.run(
      `INSERT INTO login_codes (email, hash, attempts, sent_at, expires_at) VALUES (?, ?, 0, ?, ?)
       ON CONFLICT DO UPDATE SET hash = excluded.hash, attempts = 0, sent_at = excluded.sent_at, expires_at = excluded.expires_at`,
      email,
      hash(`${email}:${code}`),
      now,
      now + CODE_MINUTES * 60_000,
    );
    if (s.mailer.ready) {
      try {
        await s.mailer.send({
          to: email,
          subject: `${code} is your My Daily Frog code`,
          code,
          lines: [`Enter this code to sign in. It works for ${CODE_MINUTES} minutes.`, 'If you did not ask for it, you can ignore this email.'],
        });
      } catch (error) {
        console.error('Sign-in mail failed:', error instanceof Error ? error.message : error);
        throw new Refusal(502, 'We could not send the email. Try again in a moment.', 'mail_failed');
      }
      return c.json({ sent: true });
    }
    if (s.env.production) {
      throw new Refusal(503, 'This server cannot send email yet. Its owner needs to set RESEND_API_KEY or SMTP_URL.', 'no_mail');
    }
    console.log(`Sign-in code for ${email}: ${code}`);
    return c.json({ sent: true, devCode: code });
  });

  app.post('/auth/email/verify', async (c) => {
    const { email, code, device } = await readJson(
      c,
      z.object({ email: schema.email, code: z.string().trim().regex(/^\d{6}$/, 'The code has 6 digits.'), device: z.string().max(80).optional() }),
    );
    s.limiter.check(`verify:${c.get('ip')}`, 40, 900_000);
    const row = s.db.get<{ hash: string; attempts: number; expires_at: number }>('SELECT * FROM login_codes WHERE email = ?', email);
    if (!row || row.expires_at < Date.now() || row.attempts >= 6) throw new Refusal(400, 'That code has expired. Ask for a new one.', 'code_expired');
    if (!sameHash(row.hash, hash(`${email}:${code}`))) {
      s.db.run('UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?', email);
      throw new Refusal(400, 'That code is not right. Check the email and try again.', 'code_wrong');
    }
    s.db.run('DELETE FROM login_codes WHERE email = ?', email);
    const { user, isNew } = s.store.ensureUser(email);
    return c.json({ token: createToken(s, user.id, 'session', device ?? 'App'), user: publicUser(user), isNew });
  });

  const googleRedirect = `${s.env.publicUrl}/api/auth/google/callback`;

  app.get('/auth/google', (c) => {
    const { google } = s.env;
    if (!google.clientId || !google.clientSecret) throw new Refusal(503, 'Google sign-in is not set up on this server.', 'no_google');
    const redirect = c.req.query('redirect') ?? '';
    const challenge = c.req.query('challenge') ?? '';
    if (!safeRedirect(s, redirect)) throw new Refusal(400, 'That return address is not allowed.', 'bad_request');
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new Refusal(400, 'The sign-in request was not complete.', 'bad_request');
    s.limiter.check(`google:${c.get('ip')}`, 30, 900_000);
    const state = newToken('session');
    s.db.run('DELETE FROM google_logins WHERE expires_at < ?', Date.now());
    s.db.run('INSERT INTO google_logins (hash, challenge, redirect, expires_at) VALUES (?, ?, ?, ?)', hash(state), challenge, redirect, Date.now() + 600_000);
    const url = new URL(google.authUrl);
    url.search = new URLSearchParams({
      client_id: google.clientId,
      redirect_uri: googleRedirect,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    }).toString();
    return c.redirect(url.toString());
  });

  app.get('/auth/google/callback', async (c) => {
    const { google } = s.env;
    const stateHash = hash(c.req.query('state') ?? '');
    const login = s.db.get<{ challenge: string; redirect: string; expires_at: number }>('SELECT * FROM google_logins WHERE hash = ? AND user_id IS NULL', stateHash);
    s.db.run('DELETE FROM google_logins WHERE hash = ?', stateHash);
    if (!login || login.expires_at < Date.now()) return c.text('This sign-in has expired. Go back to My Daily Frog and try again.', 400);
    const back = (params: Record<string, string>) => {
      const joiner = login.redirect.includes('?') ? '&' : '?';
      return c.redirect(`${login.redirect}${joiner}${new URLSearchParams(params)}`);
    };
    const code = c.req.query('code');
    if (!code) return back({ error: 'cancelled' });
    try {
      const tokenRes = await fetch(google.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: google.clientId!, client_secret: google.clientSecret!, redirect_uri: googleRedirect, grant_type: 'authorization_code' }),
        signal: AbortSignal.timeout(15_000),
      });
      const token = z.object({ access_token: z.string() }).parse(await tokenRes.json());
      const profileRes = await fetch(google.userUrl, { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(15_000) });
      const profile = z.object({ email: schema.email, email_verified: z.union([z.boolean(), z.literal('true')]), name: z.string().optional() }).parse(await profileRes.json());
      if (!profile.email_verified) return back({ error: 'unverified' });
      const { user } = s.store.ensureUser(profile.email, profile.name);
      const once = newToken('session');
      s.db.run('INSERT INTO google_logins (hash, challenge, redirect, user_id, expires_at) VALUES (?, ?, ?, ?, ?)', hash(once), login.challenge, '', user.id, Date.now() + 120_000);
      return back({ code: once });
    } catch (error) {
      if (error instanceof Refusal) return back({ error: error.code });
      console.error('Google sign-in failed:', error instanceof Error ? error.message : error);
      return back({ error: 'failed' });
    }
  });

  app.post('/auth/google/finish', async (c) => {
    const { code, verifier } = await readJson(c, z.object({ code: z.string().max(200), verifier: z.string().min(43).max(128) }));
    s.limiter.check(`verify:${c.get('ip')}`, 40, 900_000);
    const row = s.db.get<{ challenge: string; user_id: string; expires_at: number }>('SELECT * FROM google_logins WHERE hash = ? AND user_id IS NOT NULL', hash(code));
    s.db.run('DELETE FROM google_logins WHERE hash = ?', hash(code));
    if (!row || row.expires_at < Date.now() || row.challenge !== challengeFor(verifier)) {
      throw new Refusal(400, 'This sign-in has expired. Try again.', 'code_expired');
    }
    const user = s.store.user(row.user_id)!;
    return c.json({ token: createToken(s, user.id, 'session', 'Google'), user: publicUser(user), isNew: false });
  });

  app.post('/auth/signout', (c) => {
    const current = c.get('tokenHash');
    if (current) s.db.run("DELETE FROM sessions WHERE hash = ? AND kind = 'session'", current);
    return c.json({ ok: true });
  });

  app.get('/me', (c) => {
    const { user } = signedIn(c);
    const notebooks = s.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM notebooks WHERE owner_id = ? AND trashed_at IS NULL', user.id)!.n;
    const me: Me = {
      user: publicUser(user),
      plan: 'Free',
      usage: {
        notebooks,
        storageBytes: s.store.storageUsed(user.id),
        storageLimit: s.env.storageMb * 1024 ** 2,
        messagesToday: usedToday(s.db, user.id, 'messages'),
        messagesPerDay: s.env.ai.dailyMessages,
        voiceMinutesToday: Math.ceil(usedToday(s.db, user.id, 'voice') / 60),
        voiceMinutesPerDay: s.env.transcribe.dailyMinutes,
      },
    };
    return c.json(me);
  });

  app.patch('/me', async (c) => {
    const { user } = signedIn(c);
    const { name } = await readJson(c, z.object({ name: z.string().trim().min(1, 'Enter your name.').max(80) }));
    s.db.run('UPDATE users SET name = ? WHERE id = ?', name, user.id);
    return c.json({ user: publicUser({ ...user, name }) });
  });

  app.delete('/me', async (c) => {
    const { user } = signedIn(c);
    const { email } = await readJson(c, z.object({ email: schema.email }));
    if (email !== user.email) throw new Refusal(400, 'That is not the email address of this account.', 'mismatch');
    s.store.deleteUser(user);
    return c.json({ ok: true });
  });

  app.post('/me/push', async (c) => {
    const { user } = signedIn(c);
    const { token } = await readJson(c, z.object({ token: z.string().regex(/^Expo(nent)?PushToken\[[\w-]+\]$/, 'That push token is not valid.') }));
    s.db.run('INSERT OR REPLACE INTO push_tokens (token, user_id, created_at) VALUES (?, ?, ?)', token, user.id, Date.now());
    return c.json({ ok: true });
  });

  app.delete('/me/push', async (c) => {
    const { user } = signedIn(c);
    const { token } = await readJson(c, z.object({ token: z.string().max(200) }));
    s.db.run('DELETE FROM push_tokens WHERE token = ? AND user_id = ?', token, user.id);
    return c.json({ ok: true });
  });

  return app;
}
