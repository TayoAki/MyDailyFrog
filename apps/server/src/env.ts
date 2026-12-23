import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** Settings come from the environment. See .env.example for what each one does. */
export function readEnv(vars: Record<string, string | undefined> = process.env) {
  const text = (name: string): string | undefined => vars[name]?.trim() || undefined;
  const flag = (name: string): boolean => ['1', 'true', 'yes', 'on'].includes((text(name) ?? '').toLowerCase());
  const number = (name: string, fallback: number): number => {
    const v = text(name);
    if (v === undefined) return fallback;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a positive number, not "${v}".`);
    return n;
  };

  const production = vars.NODE_ENV === 'production';
  const port = number('PORT', 8787);
  const railway = text('RAILWAY_PUBLIC_DOMAIN');
  const publicUrl = (text('PUBLIC_URL') ?? (railway ? `https://${railway}` : `http://localhost:${port}`)).replace(/\/+$/, '');

  // On Railway only what is on a volume survives the next deploy.
  const volume = text('RAILWAY_VOLUME_MOUNT_PATH');
  const chosen = path.resolve(root, text('DATA_DIR') ?? volume ?? 'data');
  const dataDir = volume && path.relative(volume, chosen).startsWith('..') ? volume : chosen;

  const wanted = text('PIP_PROVIDER');
  if (wanted && wanted !== 'anthropic' && wanted !== 'openrouter') {
    throw new Error(`PIP_PROVIDER must be "anthropic" or "openrouter", not "${wanted}".`);
  }
  const provider = (wanted ?? (text('ANTHROPIC_API_KEY') ? 'anthropic' : text('OPENROUTER_API_KEY') ? 'openrouter' : null)) as 'anthropic' | 'openrouter' | null;

  // Any service with an OpenAI-style /audio/transcriptions endpoint works for voice notes.
  const customVoice = text('TRANSCRIBE_BASE_URL')?.replace(/\/+$/, '');
  const voice = customVoice
    ? { key: text('TRANSCRIBE_API_KEY'), baseUrl: customVoice, model: 'whisper-1', ready: true }
    : text('OPENAI_API_KEY')
      ? { key: text('OPENAI_API_KEY'), baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini-transcribe', ready: true }
      : { key: text('OPENROUTER_API_KEY'), baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini-transcribe', ready: Boolean(text('OPENROUTER_API_KEY')) };

  return {
    production,
    port,
    publicUrl,
    trustProxy: flag('TRUST_PROXY') || Boolean(railway),
    dataDir,
    /** Whether the notebooks are gone after the next deploy. */
    volatile: Boolean(railway) && !volume,
    webDir: path.resolve(root, text('WEB_DIR') ?? 'apps/mobile/dist'),
    fontsDir: text('FONTS_DIR'),

    signups: text('SIGNUPS') === 'closed' ? ('closed' as const) : ('open' as const),
    ownerEmail: text('OWNER_EMAIL')?.toLowerCase(),
    ownerToken: text('OWNER_ACCESS_TOKEN'),

    google: {
      clientId: text('GOOGLE_CLIENT_ID'),
      clientSecret: text('GOOGLE_CLIENT_SECRET'),
      authUrl: text('GOOGLE_AUTH_URL') ?? 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: text('GOOGLE_TOKEN_URL') ?? 'https://oauth2.googleapis.com/token',
      userUrl: text('GOOGLE_USER_URL') ?? 'https://openidconnect.googleapis.com/v1/userinfo',
    },

    mail: {
      from: text('MAIL_FROM') ?? 'My Daily Frog <frog@localhost>',
      resendKey: text('RESEND_API_KEY'),
      smtpUrl: text('SMTP_URL'),
    },

    ai: {
      /** "anthropic" also accepts a sign-in made with `ant auth login`, which needs no key here. */
      provider,
      anthropicKey: text('ANTHROPIC_API_KEY'),
      openrouterKey: text('OPENROUTER_API_KEY'),
      baseUrl: text('PIP_BASE_URL'),
      model: text('PIP_MODEL'),
      effort: text('PIP_EFFORT') ?? 'medium',
      dailyMessages: number('AI_DAILY_MESSAGES', 60),
    },

    transcribe: { ...voice, model: text('TRANSCRIBE_MODEL') ?? voice.model, dailyMinutes: number('VOICE_DAILY_MINUTES', 180) },

    maxFileMb: number('MAX_FILE_MB', 20),
    storageMb: number('STORAGE_MB', 2048),
  };
}

export type Env = ReturnType<typeof readEnv>;
