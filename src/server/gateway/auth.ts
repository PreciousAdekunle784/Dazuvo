import 'server-only';
import { after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { apiKeyPepper } from '@/server/env';
import { createAdminClient } from '@/server/supabase/admin';
import { consume, consumeKeyLimit } from '@/server/security/rateLimit';
import { errors } from './errors';
import { loadEntitlements, type Entitlements } from '@/server/billing/entitlements';
import { hashKey, parseKey, sameHash, type Scope } from './keys';

export type ApiCaller = {
  keyId: string;
  workspaceId: string;
  /** The person who created the key; requests are attributed to them. */
  userId: string | null;
  scopes: ReadonlySet<Scope>;
  /** Model IDs this key may use, or null for every model its scopes allow. */
  models: ReadonlySet<string> | null;
  /** What the workspace's plan includes. */
  plan: Entitlements;
  admin: SupabaseClient<Database>;
};

function clientIp(req: Request) {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';
}

/**
 * Authenticates a public API request by its API key. Deliberately separate
 * from dashboard sessions: cookies are never read here, and a dashboard
 * session can't call the API without a key.
 */
/** `scope` may list several: the key needs at least one of them (the handler then checks what each request needs). */
export async function authenticate(req: Request, scope: Scope | readonly Scope[]): Promise<ApiCaller> {
  const pepper = apiKeyPepper();
  const admin = createAdminClient();
  if (!pepper || !admin) throw errors.unavailable('DAZUVO’s API isn’t configured on this server yet.', 'api_not_configured');

  const header = req.headers.get('authorization') ?? '';
  const raw = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
  const refuse = async (message?: string, code?: string) => {
    // Failed attempts are limited per address, so keys can't be guessed at volume.
    if (!(await consume('apiAuth', clientIp(req)))) throw errors.rateLimited('Too many failed authentication attempts. Wait a minute.', 60, 'auth_rate_limited');
    return errors.unauthenticated(message, code);
  };
  if (!raw) throw await refuse();
  const parsed = parseKey(raw);
  if (!parsed) throw await refuse('That isn’t a valid DAZUVO API key.', 'invalid_api_key');

  const { data: key } = await admin
    .from('api_keys')
    .select('id, workspace_id, key_hash, created_by, expires_at, revoked_at, last_used_at, rate_limit_per_minute, monthly_request_quota, api_key_permissions(scope), api_key_models(model_id)')
    .eq('lookup', parsed.lookup)
    .maybeSingle();
  if (!key || !sameHash(key.key_hash, hashKey(raw, pepper))) throw await refuse('That isn’t a valid DAZUVO API key.', 'invalid_api_key');
  if (key.revoked_at) throw errors.unauthenticated('This API key has been revoked.', 'api_key_revoked');
  if (key.expires_at && new Date(key.expires_at) <= new Date()) throw errors.unauthenticated('This API key has expired.', 'api_key_expired');

  // A key stops working if the person who created it is suspended.
  if (key.created_by) {
    const { data: owner } = await admin.from('profiles').select('account_status').eq('id', key.created_by).maybeSingle();
    if (owner?.account_status === 'suspended') throw errors.forbidden('This API key’s owner account is suspended.', 'owner_suspended');
  }

  const scopes = new Set(key.api_key_permissions.map((p) => p.scope as Scope));
  const wanted: readonly Scope[] = typeof scope === 'string' ? [scope] : scope;
  if (!wanted.some((s) => scopes.has(s))) {
    throw errors.forbidden(`This API key doesn’t have the ${wanted.map((s) => `“${s}”`).join(' or ')} permission.`, 'missing_scope');
  }

  if (!(await consumeKeyLimit(key.id, key.rate_limit_per_minute))) {
    throw errors.rateLimited(`This key allows ${key.rate_limit_per_minute} requests per minute.`, 60);
  }
  if (key.monthly_request_quota) {
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const { count } = await admin
      .from('ai_requests')
      .select('id', { count: 'exact', head: true })
      .eq('api_key_id', key.id)
      .gte('created_at', monthStart.toISOString());
    if ((count ?? 0) >= key.monthly_request_quota) {
      const next = new Date(monthStart);
      next.setUTCMonth(next.getUTCMonth() + 1);
      throw errors.rateLimited(`This key’s monthly quota of ${key.monthly_request_quota} requests is used up.`, Math.ceil((next.getTime() - Date.now()) / 1000), 'quota_exceeded');
    }
  }

  // Record use at most once a minute per key.
  if (!key.last_used_at || Date.now() - new Date(key.last_used_at).getTime() > 60_000) {
    after(async () => {
      await admin.from('api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id);
    });
  }

  const plan = await loadEntitlements(admin, key.workspace_id);
  if (!plan) throw errors.unavailable('DAZUVO couldn’t check this workspace’s plan just now. Try again shortly.', 'plan_unavailable');

  return {
    keyId: key.id,
    workspaceId: key.workspace_id,
    plan,
    userId: key.created_by,
    scopes,
    models: key.api_key_models.length ? new Set(key.api_key_models.map((m) => m.model_id)) : null,
    admin,
  };
}
