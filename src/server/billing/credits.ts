import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import type { Quantities, UsageKind } from '@/server/ai/pricing';
import { describeLimit, type LimitReason } from './creditRules';

export { CHAT_OUTPUT_ESTIMATE, chatEstimate, describeLimit, type LimitReason } from './creditRules';

/**
 * The credit engine, from the server's side. Every model request:
 *   1. reserveCredits() before it runs: holds the estimate, or says why it can't run
 *   2. passes the hold's ID to the request log (recordAiEvent), which settles it
 *      with what was actually used, or releases it if the request failed
 * The arithmetic and the locking are in the database (reserve_credits,
 * settle_credits, release_credits), so concurrent requests can't spend the
 * same credits and nothing here can make a balance go negative.
 */

type Client = SupabaseClient<Database>;

export type Hold =
  | { ok: true; reservationId: string | null; credits: number }
  | {
      ok: false;
      /** 429 when the allowance is spent; 503 when the allowance couldn't be checked. */
      status: 429 | 503;
      code: 'usage_limit_reached' | 'usage_unavailable';
      reason: LimitReason | 'unavailable';
      message: string;
      retryAfter: number;
      resetsAt: string | null;
      credits: number | null;
    };

type ReserveResult = {
  ok: boolean;
  reservation_id?: string;
  credits?: number;
  reason?: LimitReason | 'no_policy';
  resets_at?: string | null;
};

/** Only the quantities the engine prices, without empty ones. */
function clean(q: Quantities): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of ['inputTokens', 'outputTokens', 'images', 'audioMs', 'videoMs', 'characters'] as const) {
    const v = q[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = Math.round(v);
  }
  return out;
}

const UNAVAILABLE: Hold = {
  ok: false,
  status: 503,
  code: 'usage_unavailable',
  reason: 'unavailable',
  message: 'DAZUVO couldn’t check this workspace’s AI allowance just now. Try again in a moment.',
  retryAfter: 5,
  resetsAt: null,
  credits: null,
};

/**
 * Holds the credits a request is expected to cost. Fails closed: if the
 * allowance can't be checked, the request doesn't run. With `dryRun` nothing
 * is held; it only says whether the request would be accepted now.
 */
export async function reserveCredits(
  admin: Client,
  r: { workspaceId: string; userId: string; modelId: string | null; kind: UsageKind; estimate: Quantities; requestId: string; ttlSeconds?: number; dryRun?: boolean },
): Promise<Hold> {
  const { data, error } = await admin.rpc('reserve_credits', {
    p_workspace: r.workspaceId,
    p_user: r.userId,
    p_model: r.modelId as string,
    p_kind: r.kind,
    p_estimate: clean(r.estimate),
    p_request_id: r.requestId.slice(0, 100),
    p_ttl_seconds: r.ttlSeconds ?? 900,
    p_dry_run: r.dryRun ?? false,
  });
  if (error) {
    console.error('[credits] reserve failed:', error.message);
    return UNAVAILABLE;
  }
  const res = data as ReserveResult;
  if (res.ok) return { ok: true, reservationId: res.reservation_id ?? null, credits: res.credits ?? 0 };
  if (!res.reason || res.reason === 'no_policy') {
    console.error('[credits] no usage policy for the workspace’s plan');
    return UNAVAILABLE;
  }
  const d = describeLimit(res.reason, res.resets_at ?? null, res.credits ?? null);
  return { ok: false, status: 429, code: 'usage_limit_reached', reason: res.reason, message: d.message, retryAfter: d.retryAfter, resetsAt: res.resets_at ?? null, credits: res.credits ?? null };
}

/** Charges a finished request for what it used. Safe to call twice. */
export async function settleCredits(admin: Client, reservationId: string, used: Quantities) {
  const { error } = await admin.rpc('settle_credits', { p_reservation: reservationId, p_quantities: clean(used) });
  // The hold expires and is released if this fails; the request log still has the quantities.
  if (error) console.error('[credits] settle failed:', reservationId, error.message);
}

/** Gives back a hold for a request that failed or never ran. Safe to call twice. */
export async function releaseCredits(admin: Client, reservationId: string) {
  const { error } = await admin.rpc('release_credits', { p_reservation: reservationId });
  if (error) console.error('[credits] release failed:', reservationId, error.message);
}

/** Whether a stopped request used anything worth charging. */
export function usedAnything(q: Quantities) {
  return !!((q.outputTokens ?? 0) > 0 || (q.characters ?? 0) > 0 || (q.images ?? 0) > 0 || (q.audioMs ?? 0) > 0 || (q.videoMs ?? 0) > 0);
}

/** Releases holds left behind by requests that never finished, and writes off expired credits. */
export async function sweepCredits(admin: Client): Promise<{ released: number; expired: number }> {
  const { data: stale } = await admin.from('usage_reservations').select('id').eq('status', 'held').lt('expires_at', new Date().toISOString()).limit(200);
  let released = 0;
  for (const r of stale ?? []) {
    const { data } = await admin.rpc('release_credits', { p_reservation: r.id });
    if (data) released++;
  }
  const { data: expired, error } = await admin.rpc('expire_credit_lots');
  if (error) console.error('[credits] expiry failed:', error.message);
  return { released, expired: (expired as number | null) ?? 0 };
}
