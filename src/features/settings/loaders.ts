import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { shortDate } from '@/lib/format';
import { monthEnd } from '@/server/ai/pricing';
import { displayKey } from '@/server/gateway/keys';
import type { KeyRow } from '@/features/settings/ApiKeyForms';

const num = (n: number) => n.toLocaleString('en-US');

export type UsageRow = Database['public']['Functions']['workspace_usage_summary']['Returns'][number];

/** The quantities a row used, leaving out the kinds it didn't use. */
export function volume(r: UsageRow) {
  const parts = [
    (Number(r.input_tokens) || Number(r.output_tokens)) && `${num(Number(r.input_tokens))} in · ${num(Number(r.output_tokens))} out tokens`,
    Number(r.images) && `${num(Number(r.images))} image${Number(r.images) === 1 ? '' : 's'}`,
    Number(r.audio_ms) && `${num(Math.round(Number(r.audio_ms) / 1000))} s of audio`,
    Number(r.video_ms) && `${num(Math.round(Number(r.video_ms) / 1000))} s of video`,
    Number(r.characters) && `${num(Number(r.characters))} characters read aloud`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}

/** The workspace's plan and what it includes, as the server decides it. */
export async function loadPlan(supabase: SupabaseClient<Database>, workspaceId: string) {
  const [{ data }, { data: models }, { data: features }, { data: usage }] = await Promise.all([
    supabase.rpc('workspace_entitlements', { p_workspace: workspaceId }),
    supabase.from('ai_models').select('id, display_name').eq('enabled', true).order('sort').order('display_name'),
    supabase.from('features').select('key, name').eq('status', 'available').order('sort'),
    supabase.rpc('workspace_usage', { p_workspace: workspaceId }),
  ]);
  const u = usage as {
    hourly: { allowance: number | null; used: number; resets_at: string | null };
    monthly: { allowance: number | null; used: number; period_end: string };
    purchased: { balance: number; next_expiry: string | null; past_hourly: boolean | null };
  } | null;
  const e = data as { plan: { name: string; tier: 'free' | 'paid' }; subscription: { current_period_end: string | null } | null; models: string[]; features: string[] } | null;
  if (!e) return null;
  const inPlan = new Set(e.models);
  return {
    name: e.plan.name,
    tier: e.plan.tier,
    ends: e.subscription?.current_period_end ?? null,
    models: (models ?? []).filter((m) => inPlan.has(m.id)).map((m) => m.display_name),
    locked: (models ?? []).filter((m) => !inPlan.has(m.id)).map((m) => m.display_name),
    features: (features ?? []).filter((f) => e.features.includes(f.key)).map((f) => f.name),
    usage: u,
  };
}

/** This month's AI usage, as quantities: costs are DAZUVO's, not the workspace's. */
export async function loadUsage(supabase: SupabaseClient<Database>, workspaceId: string) {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [{ data: rows, error }, { data: quota }] = await Promise.all([
    supabase.rpc('workspace_usage_summary', { p_workspace: workspaceId, p_from: from.toISOString(), p_to: new Date(now.getTime() + 60_000).toISOString() }),
    supabase.from('workspace_quotas').select('monthly_requests, monthly_cost_usd').eq('workspace_id', workspaceId).maybeSingle(),
  ]);
  const list = rows ?? [];
  const requests = list.reduce((s, r) => s + Number(r.requests), 0);
  const errors = list.reduce((s, r) => s + Number(r.errors), 0);
  return {
    failed: !!error,
    rows: list,
    counted: requests - errors,
    errors,
    limit: quota?.monthly_requests ?? null,
    spendLimit: quota?.monthly_cost_usd !== null && quota?.monthly_cost_usd !== undefined,
    resets: monthEnd(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }),
  };
}

/** The workspace's keys, as RLS lets an owner or admin see them (never the hash). */
export async function loadKeys(supabase: SupabaseClient<Database>, workspaceId: string) {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [{ data: rows }, { data: models }, { data: usage }] = await Promise.all([
    supabase
      .from('api_keys')
      .select('id, name, lookup, created_at, expires_at, revoked_at, last_used_at, rotated_from, rate_limit_per_minute, monthly_request_quota, api_key_permissions(scope), api_key_models(model_id)')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase.from('ai_models').select('id, display_name, slug, enabled').order('display_name'),
    supabase.from('ai_requests').select('api_key_id').eq('workspace_id', workspaceId).eq('source', 'api').gte('created_at', monthStart.toISOString()).limit(50000),
  ]);
  const counts = new Map<string, number>();
  for (const u of usage ?? []) if (u.api_key_id) counts.set(u.api_key_id, (counts.get(u.api_key_id) ?? 0) + 1);
  const modelName = new Map((models ?? []).map((m) => [m.id, m.slug]));
  const now = Date.now();
  const keys: KeyRow[] = (rows ?? []).map((k) => {
    const expired = k.expires_at && new Date(k.expires_at).getTime() <= now;
    // A key with an expiry inside the next day that a newer key replaced is in its rotation grace period.
    const rotating = !expired && k.expires_at && (rows ?? []).some((o) => o.rotated_from === k.id);
    return {
      id: k.id,
      name: k.name,
      prefix: displayKey(k.lookup),
      scopes: k.api_key_permissions.map((p) => p.scope),
      models: k.api_key_models.map((m) => modelName.get(m.model_id) ?? 'removed model'),
      created: shortDate(k.created_at),
      lastUsed: k.last_used_at ? shortDate(k.last_used_at) : null,
      expires: k.expires_at ? shortDate(k.expires_at) : null,
      status: k.revoked_at ? 'revoked' : expired ? 'expired' : rotating ? 'expiring' : 'active',
      rateLimit: k.rate_limit_per_minute,
      quota: k.monthly_request_quota,
      usedThisMonth: counts.get(k.id) ?? 0,
    };
  });
  return {
    keys,
    models: (models ?? []).filter((m) => m.enabled).map((m) => ({ id: m.id, name: m.display_name, slug: m.slug })),
  };
}
