import { parseArgs } from 'node:util';
import { createToken } from './auth';
import { readEnv } from './env';
import * as schema from './schemas';
import { createServices } from './server';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { email: { type: 'string' }, name: { type: 'string', default: 'Command line' } } });
const email = schema.email.safeParse(values.email ?? positionals[0] ?? process.env.OWNER_EMAIL);
if (!email.success) {
  console.error('Usage: npm run token -- you@example.com [--name "My tablet"]');
  process.exit(1);
}
const env = readEnv();
env.ownerEmail = email.data;
const s = createServices(env);
const { user } = s.store.ensureUser(email.data);
console.log(`Access token for ${user.email}. It is shown only once:\n\n${createToken(s, user.id, 'access', values.name)}\n`);
s.db.close();
