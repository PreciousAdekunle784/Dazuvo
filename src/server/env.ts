import 'server-only';

function read(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== '' ? v.trim() : undefined;
}

export function supabaseConfig() {
  const url = read('NEXT_PUBLIC_SUPABASE_URL');
  const key = read('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') ?? read('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  if (!url || !key) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (see docs/SETUP.md).',
    );
  }
  return { url, key };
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
