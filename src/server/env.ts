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

export function aiProviderName(): string | undefined {
  return read('AI_PROVIDER');
}
