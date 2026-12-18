'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser, canManageWorkspace } from '@/server/auth/session';
import { currentWorkspace } from '@/server/workspace';
import { consume } from '@/server/security/rateLimit';
import { apiKeyPepper } from '@/server/env';
import { generateKey, SCOPES } from '@/server/gateway/keys';
import type { ActionState } from '@/lib/validation';

export type KeyActionState = ActionState & {
  /** The full key. Returned once, straight after it is made, and never stored. */
  secret?: string;
  keyName?: string;
};

const EXPIRY_DAYS = { never: null, '30': 30, '90': 90, '365': 365 } as const;

const createSchema = z.object({
  name: z.string().trim().min(1, 'Name the key so you can recognise it later.').max(60, 'Use 60 characters or fewer.'),
  scopes: z
    .array(z.enum(SCOPES))
    .min(1, 'Choose at least one permission.')
    // Business Brain context is only ever sent with chat requests.
    .refine((s) => !s.includes('business_context') || s.includes('chat'), 'Business Brain context needs Chat completions too.'),
  models: z.array(z.uuid()).max(100),
  expiry: z.enum(['never', '30', '90', '365']),
  rateLimit: z.coerce.number().int('Use a whole number.').min(1, 'Use at least 1.').max(600, 'Use 600 or fewer.'),
  quota: z.union([z.literal(''), z.coerce.number().int('Use a whole number.').min(1, 'Use at least 1.').max(10_000_000, 'Use 10,000,000 or fewer.')]),
});

const PATH = '/app/settings?tab=api';

async function manager() {
  const session = await requireActiveUser(PATH);
  const current = await currentWorkspace(session);
  if (!current || !canManageWorkspace(current.role)) return null;
  return { session, workspaceId: current.workspace.id };
}

function rpcMessage(message: string | undefined) {
  if (message?.includes('too_many_keys')) return 'A workspace can have up to 50 active keys. Revoke one you no longer use first.';
  if (message?.includes('not_allowed')) return 'Only workspace owners and admins can manage API keys.';
  return 'The key couldn’t be created. Try again.';
}

/**
 * Creates a workspace API key. The secret is generated and hashed here; only
 * the hash reaches the database, through a function that checks the caller's
 * role again and writes the audit log.
 */
export async function createApiKeyAction(_: KeyActionState, fd: FormData): Promise<KeyActionState> {
  const ctx = await manager();
  if (!ctx) return { message: 'Only workspace owners and admins can manage API keys.' };
  const pepper = apiKeyPepper();
  if (!pepper) return { message: 'API keys aren’t switched on for this platform yet.' };

  const parsed = createSchema.safeParse({
    name: fd.get('name') ?? '',
    scopes: fd.getAll('scopes').map(String),
    models: fd.getAll('models').map(String),
    expiry: fd.get('expiry') ?? 'never',
    rateLimit: fd.get('rateLimit') || 60,
    quota: fd.get('quota')?.toString().trim() ?? '',
  });
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      errors[key] ??= issue.message;
    }
    return { errors, values: { name: String(fd.get('name') ?? '') } };
  }
  if (!(await consume('apiKeys', ctx.session.profile.id))) return { message: 'Too many keys made in a short time. Wait a few minutes and try again.' };

  const v = parsed.data;
  const { supabase } = ctx.session;
  // Only models that are switched on can be put on an allow-list.
  let models: string[] = [];
  if (v.models.length) {
    const { data } = await supabase.from('ai_models').select('id').in('id', v.models).eq('enabled', true);
    models = (data ?? []).map((m) => m.id);
    if (models.length !== v.models.length) return { errors: { models: 'One of those models isn’t available any more. Reload the page and choose again.' } };
  }
  const days = EXPIRY_DAYS[v.expiry];
  const { key, lookup, hash } = generateKey(pepper);
  const { error } = await supabase.rpc('create_api_key', {
    p_workspace: ctx.workspaceId,
    p_name: v.name,
    p_lookup: lookup,
    p_hash: hash,
    p_scopes: v.scopes,
    p_models: models,
    p_expires_at: days ? new Date(Date.now() + days * 86_400_000).toISOString() : (null as unknown as string),
    p_rate_limit: v.rateLimit,
    p_quota: v.quota === '' ? (null as unknown as number) : v.quota,
  });
  if (error) return { message: rpcMessage(error.message) };
  revalidatePath('/app/settings');
  return { ok: true, secret: key, keyName: v.name, message: 'Key created. Copy it now: it won’t be shown again.' };
}

const idSchema = z.uuid();

export async function revokeApiKeyAction(fd: FormData) {
  const ctx = await manager();
  const id = idSchema.safeParse(fd.get('id'));
  if (!ctx || !id.success) return;
  await ctx.session.supabase.rpc('revoke_api_key', { p_key: id.data });
  revalidatePath('/app/settings');
}

/** How long a rotated key keeps working, so callers can switch to the new one. */
const ROTATION_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Makes a new key with the same settings and gives the old one 24 hours before
 * it stops working.
 */
export async function rotateApiKeyAction(_: KeyActionState, fd: FormData): Promise<KeyActionState> {
  const ctx = await manager();
  if (!ctx) return { message: 'Only workspace owners and admins can manage API keys.' };
  const pepper = apiKeyPepper();
  if (!pepper) return { message: 'API keys aren’t switched on for this platform yet.' };
  const id = idSchema.safeParse(fd.get('id'));
  if (!id.success) return { message: 'That key couldn’t be found. Reload the page.' };
  if (!(await consume('apiKeys', ctx.session.profile.id))) return { message: 'Too many keys made in a short time. Wait a few minutes and try again.' };

  const { supabase } = ctx.session;
  const { data: old } = await supabase
    .from('api_keys')
    .select('id, name, workspace_id, expires_at, revoked_at, rate_limit_per_minute, monthly_request_quota, api_key_permissions(scope), api_key_models(model_id)')
    .eq('id', id.data)
    .eq('workspace_id', ctx.workspaceId)
    .maybeSingle();
  if (!old || old.revoked_at || (old.expires_at && new Date(old.expires_at) <= new Date())) return { message: 'Only active keys can be rotated.' };

  const { key, lookup, hash } = generateKey(pepper);
  const { error } = await supabase.rpc('create_api_key', {
    p_workspace: ctx.workspaceId,
    p_name: old.name,
    p_lookup: lookup,
    p_hash: hash,
    p_scopes: old.api_key_permissions.map((p) => p.scope),
    p_models: old.api_key_models.map((m) => m.model_id),
    p_expires_at: old.expires_at as string,
    p_rate_limit: old.rate_limit_per_minute,
    p_quota: old.monthly_request_quota as number,
    p_rotated_from: old.id,
  });
  if (error) return { message: rpcMessage(error.message) };
  const until = new Date(Date.now() + ROTATION_GRACE_MS).toISOString();
  await supabase.rpc('revoke_api_key', { p_key: old.id, p_until: until });
  revalidatePath('/app/settings');
  return { ok: true, secret: key, keyName: old.name, message: 'New key created. The old key keeps working for 24 hours, then stops.' };
}
