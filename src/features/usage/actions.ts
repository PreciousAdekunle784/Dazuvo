'use server';

import { requireWorkspace } from '@/server/auth/session';
import { loadUsageSnapshot } from '@/server/billing/usageStatus';
import type { UsageSnapshot } from '@/lib/usage';

/** The caller's allowance in their current workspace, read from the server. */
export async function usageStatusAction(): Promise<UsageSnapshot | null> {
  const { supabase, workspace, profile } = await requireWorkspace();
  return loadUsageSnapshot(supabase, { workspaceId: workspace.id, userId: profile.id });
}
