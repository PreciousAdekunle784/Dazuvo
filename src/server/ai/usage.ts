import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { monthEnd, providerCost, selfHostedCost, UNPRICED, type Costing, type Quantities, type UsageKind } from './pricing';

export { MODALITY, type Costing, type CostBasis, type Quantities, type UsageKind } from './pricing';

/**
 * Usage accounting: what a request used, and what it cost DAZUVO.
 *
 * Costs come only from figures an administrator entered:
 *   external providers  the quantities × the provider's prices in ai_prices
 *   DAZUVO's servers    processing time × the server's hourly rate ÷ its concurrency limit
 * When the figure it needs isn't there (no price, no rate, or a quantity the
 * provider didn't report), the request is recorded as unpriced: no cost is
 * claimed rather than a guessed one.
 */

type Client = SupabaseClient<Database>;
/** Works out a served request's cost from the provider's kind and the figures entered for it. */
export async function costOf(admin: Client, kind: UsageKind, provider: string, providerKind: 'self_hosted' | 'external' | 'test' | undefined, model: string, q: Quantities): Promise<Costing> {
  if (providerKind === 'test') return { basis: 'not_billable', providerCost: null, selfHostedCost: null, price: {} };
  if (providerKind === 'external') {
    const { data } = await admin.from('ai_prices').select('*').eq('provider_id', provider).eq('provider_model_id', model).maybeSingle();
    return providerCost(kind, q, data);
  }
  if (providerKind === 'self_hosted') {
    const { data } = await admin.from('inference_servers').select('hourly_cost_usd, max_concurrency').eq('provider_id', provider).maybeSingle();
    return selfHostedCost(q, data);
  }
  return UNPRICED('provider_kind');
}

// ─────────────────────────── Workspace limits ───────────────────────────

export type QuotaCheck = { ok: true } | { ok: false; message: string; retryAfter: number };

/**
 * Whether a workspace may run another AI request this month, under the limits
 * an administrator set for it. No limits set: always yes. If the limits can't
 * be read, the request goes ahead and the failure is logged, so a database
 * hiccup doesn't stop all AI work.
 */
export async function checkWorkspaceQuota(admin: Client, workspaceId: string | null | undefined): Promise<QuotaCheck> {
  if (!workspaceId) return { ok: true };
  const { data: quota, error } = await admin.from('workspace_quotas').select('monthly_requests, monthly_cost_usd').eq('workspace_id', workspaceId).maybeSingle();
  if (error) {
    console.error('[usage] workspace limits unreadable:', error.message);
    return { ok: true };
  }
  if (!quota) return { ok: true };
  const { data: used, error: e2 } = await admin.rpc('workspace_month_usage', { p_workspace: workspaceId });
  if (e2) {
    console.error('[usage] workspace usage unreadable:', e2.message);
    return { ok: true };
  }
  const row = (used as { requests: number; cost_usd: number | string }[] | null)?.[0] ?? { requests: 0, cost_usd: 0 };
  const end = monthEnd();
  const retryAfter = Math.max(Math.ceil((end.getTime() - Date.now()) / 1000), 1);
  const resets = end.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  if (quota.monthly_requests !== null && Number(row.requests) >= quota.monthly_requests) {
    return { ok: false, retryAfter, message: `This workspace has reached its limit of ${quota.monthly_requests.toLocaleString('en-US')} AI request${quota.monthly_requests === 1 ? '' : 's'} a month. The limit resets on ${resets}.` };
  }
  if (quota.monthly_cost_usd !== null && Number(row.cost_usd) >= Number(quota.monthly_cost_usd)) {
    return { ok: false, retryAfter, message: `This workspace has reached its AI usage limit for this month. The limit resets on ${resets}.` };
  }
  return { ok: true };
}
