import 'server-only';
import { readEnv, supabasePublicConfig } from '@/lib/supabase/config';

const read = (name: string) => readEnv(name);

export function supabaseConfig() {
  const config = supabasePublicConfig();
  if (!config) {
    throw new Error(
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or their NEXT_PUBLIC_ forms); see docs/SETUP.md.',
    );
  }
  return config;
}

/** Service-role key. Server-only; undefined when not configured. */
export function serviceRoleKey(): string | undefined {
  return read('SUPABASE_SECRET_KEY') ?? read('SUPABASE_SERVICE_ROLE_KEY');
}

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
  from: string;
};

/** SMTP settings, or null when email delivery is not configured. */
export function smtpConfig(): SmtpConfig | null {
  const host = read('SMTP_HOST');
  const from = read('EMAIL_FROM');
  if (!host || !from) return null;
  return {
    host,
    port: Number(read('SMTP_PORT') ?? 587),
    secure: read('SMTP_SECURE') === 'true',
    user: read('SMTP_USER'),
    password: read('SMTP_PASSWORD'),
    from,
  };
}

/**
 * DAZUVO's own model server: any server that speaks the widely used
 * OpenAI-style HTTP API (chat completions, audio transcriptions, audio speech),
 * which most self-hosted model servers provide. Null when not configured.
 */
export function modelServerConfig(): { baseUrl: string; apiKey?: string } | null {
  const raw = read('DAZUVO_AI_BASE_URL');
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return { baseUrl: url.toString().replace(/\/+$/, ''), apiKey: read('DAZUVO_AI_API_KEY') };
  } catch {
    console.error('[ai] DAZUVO_AI_BASE_URL is not a valid URL.');
    return null;
  }
}

/**
 * Server-side secret mixed into every API key hash (HMAC-SHA256). Without it
 * the public API and key creation are switched off. At least 32 characters.
 * Changing it invalidates every existing API key.
 */
export function apiKeyPepper(): string | null {
  const v = read('DAZUVO_API_KEY_PEPPER');
  if (!v) return null;
  if (v.length < 32) {
    console.error('[api] DAZUVO_API_KEY_PEPPER must be at least 32 characters.');
    return null;
  }
  return v;
}

/**
 * Secret that scheduled jobs (Supabase pg_cron, or another scheduler) send to
 * DAZUVO's internal endpoints as a Bearer token. At least 32 characters; null when unset.
 */
export function cronSecret(): string | null {
  const v = read('DAZUVO_CRON_SECRET');
  if (!v) return null;
  if (v.length < 32) {
    console.error('[internal] DAZUVO_CRON_SECRET must be at least 32 characters.');
    return null;
  }
  return v;
}
