import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import type { UsageSnapshot } from '@/lib/usage';
import { createAdminClient } from '@/server/supabase/admin';
import { chatEstimate, reserveCredits } from './credits';

type Raw = {
  hourly: { allowance: number | null; used: number; resets_at: string | null };
  monthly: { allowance: number | null; used: number; period_end: string };
  purchased: { balance: number; past_hourly: boolean | null };
  now: string;
};

/**
 * Ways to add capacity that exist. Each is switched on by the stage that
 * builds its checkout (B4 subscriptions, B5 top-ups and boosts); until then
 * the dashboard shows no control for it.
 */
export const CAPACITY_ACTIONS: UsageSnapshot['can'] = { upgrade: false, buyCredits: false, extend: false };

/**
 * The allowance for one person in one workspace, read from the credit engine.
 * `blocked` asks the engine itself (a dry run that holds nothing) whether an
 * ordinary message would be accepted now, so the dashboard never guesses.
 * Returns null if the allowance can't be read; the dashboard then shows nothing.
 */
export async function loadUsageSnapshot(
  supabase: SupabaseClient<Database>,
  r: { workspaceId: string; userId: string },
): Promise<UsageSnapshot | null> {
  const admin = createAdminClient();
  const [{ data, error }, { data: ent }, check] = await Promise.all([
    supabase.rpc('workspace_usage', { p_workspace: r.workspaceId }),
    supabase.rpc('workspace_entitlements', { p_workspace: r.workspaceId }),
    admin
      ? reserveCredits(admin, {
          workspaceId: r.workspaceId,
          userId: r.userId,
          modelId: null,
          kind: 'chat',
          estimate: chatEstimate(0),
          requestId: `check:${r.userId}`,
          dryRun: true,
        })
      : null,
  ]);
  const u = data as Raw | null;
  const tier = (ent as { plan?: { tier?: string } } | null)?.plan?.tier;
  if (error || !u || (tier !== 'free' && tier !== 'paid') || u.hourly.allowance === null || u.monthly.allowance === null) return null;
  const blocked = check && !check.ok && (check.reason === 'hourly' || check.reason === 'monthly') ? { reason: check.reason, resetsAt: check.resetsAt } : null;
  return {
    tier,
    hourly: { allowance: u.hourly.allowance, used: u.hourly.used, resetsAt: u.hourly.resets_at },
    monthly: { allowance: u.monthly.allowance, used: u.monthly.used, renewsAt: u.monthly.period_end },
    purchased: { balance: u.purchased.balance, usableAfterHourly: !!u.purchased.past_hourly },
    blocked,
    can: CAPACITY_ACTIONS,
    serverNow: u.now,
  };
}
