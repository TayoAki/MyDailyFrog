import { readEnv } from './env';
import { startServer } from './server';

const env = readEnv();
const running = await startServer(env);
running.scheduler.start();

const { services: s } = running;
console.log(`My Daily Frog is running at ${env.publicUrl}`);
console.log(`  Notebooks: ${env.dataDir}${env.volatile ? '. NO VOLUME IS ATTACHED: they are lost with the next deploy' : ''}`);
console.log(`  Pip:       ${s.pip.ready ? `on (${env.ai.provider})` : 'off. Set ANTHROPIC_API_KEY or OPENROUTER_API_KEY'}`);
console.log(`  Voice:     ${s.transcriber.ready ? `on (${new URL(env.transcribe.baseUrl).hostname})` : 'off. Set OPENAI_API_KEY or OPENROUTER_API_KEY'}`);
console.log(`  Email:     ${s.mailer.ready ? 'on' : env.production ? 'off. Set RESEND_API_KEY or SMTP_URL so that people can sign in' : 'off. Sign-in codes are shown here and in the app'}`);
console.log(`  Google:    ${env.google.clientId && env.google.clientSecret ? 'on' : 'off. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET'}`);

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) process.exit(1);
    stopping = true;
    void running.close().then(() => process.exit(0));
  });
}
