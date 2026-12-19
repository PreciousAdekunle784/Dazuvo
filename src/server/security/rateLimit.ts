import 'server-only';
import { createAdminClient } from '@/server/supabase/admin';

type Rule = { limit: number; windowSeconds: number };

export const LIMITS = {
  register: { limit: 5, windowSeconds: 3600 },
  login: { limit: 10, windowSeconds: 600 },
  resend: { limit: 3, windowSeconds: 900 },
  recover: { limit: 3, windowSeconds: 900 },
  invite: { limit: 20, windowSeconds: 600 },
  upload: { limit: 60, windowSeconds: 600 },
  teamInvite: { limit: 20, windowSeconds: 3600 },
  ai: { limit: 40, windowSeconds: 600 },
  transcribe: { limit: 60, windowSeconds: 600 },
  speech: { limit: 200, windowSeconds: 600 },
  // Requests with a missing or wrong API key, per client address.
  apiAuth: { limit: 30, windowSeconds: 60 },
  apiKeys: { limit: 10, windowSeconds: 600 },
  // Full account downloads, per person.
  export: { limit: 5, windowSeconds: 3600 },
} satisfies Record<string, Rule>;

// Development fallback when the secret key is absent. Not shared across instances.
const memory = new Map<string, { start: number; hits: number }>();

function consumeInMemory(key: string, { limit, windowSeconds }: Rule) {
  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || now - entry.start > windowSeconds * 1000) {
    memory.set(key, { start: now, hits: 1 });
    return true;
  }
  entry.hits += 1;
  return entry.hits <= limit;
}

/**
 * Returns true when the action may proceed. Backed by Postgres in production
 * so limits hold across serverless instances.
 */
export async function consume(bucket: keyof typeof LIMITS, ...parts: string[]): Promise<boolean> {
  if (process.env.DAZUVO_DISABLE_RATE_LIMIT === 'true' && process.env.NODE_ENV !== 'production') return true;
  const rule = LIMITS[bucket];
  const key = `${bucket}:${parts.map((p) => p.toLowerCase()).join(':')}`.slice(0, 200);
  const admin = createAdminClient();
  if (!admin) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[rate-limit] SUPABASE_SECRET_KEY is not set; using per-instance limits.');
    }
    return consumeInMemory(key, rule);
  }
  const { data, error } = await admin.rpc('consume_rate_limit', {
    p_key: key,
    p_limit: rule.limit,
    p_window_seconds: rule.windowSeconds,
  });
  if (error) {
    console.error('[rate-limit] check failed', error.message);
    return consumeInMemory(key, rule);
  }
  return data === true;
}

/**
 * A limit configured per API key (requests per minute). Unlike the abuse
 * limits above it is part of the product, so it applies in every environment.
 */
export async function consumeKeyLimit(keyId: string, perMinute: number): Promise<boolean> {
  const rule = { limit: perMinute, windowSeconds: 60 };
  const key = `apikey:${keyId}`;
  const admin = createAdminClient();
  if (!admin) return consumeInMemory(key, rule);
  const { data, error } = await admin.rpc('consume_rate_limit', { p_key: key, p_limit: rule.limit, p_window_seconds: rule.windowSeconds });
  if (error) {
    console.error('[rate-limit] key check failed', error.message);
    return consumeInMemory(key, rule);
  }
  return data === true;
}
