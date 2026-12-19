import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';

/**
 * What a workspace may use, from its plan. This is the server's single answer:
 * the dashboard, voice and the developer API all ask it, and the database
 * function behind it (workspace_entitlements) decides the plan from the
 * workspace's subscription, never from anything the browser sends.
 */

export const FEATURES = ['business_brain', 'web_research', 'file_understanding', 'image_generation', 'image_editing', 'audio', 'video'] as const;
export type Feature = (typeof FEATURES)[number];

export type PlanSummary = { id: string; key: string; name: string; tier: 'free' | 'paid' };
export type SubscriptionSummary = { id: string; status: 'trialing' | 'active' | 'past_due'; source: 'admin_grant' | 'payment'; current_period_end: string | null; cancel_at_period_end: boolean };
export type Entitlements = {
  plan: PlanSummary;
  subscription: SubscriptionSummary | null;
  /** Model IDs (ai_models.id) the plan includes. */
  models: ReadonlySet<string>;
  /** Capabilities the plan includes that DAZUVO offers. */
  features: ReadonlySet<string>;
};

type Raw = { plan: PlanSummary; subscription: SubscriptionSummary | null; models: string[]; features: string[] };

/** The workspace's entitlements, or null if they can't be read (the caller refuses the request). */
export async function loadEntitlements(admin: SupabaseClient<Database>, workspaceId: string): Promise<Entitlements | null> {
  const { data, error } = await admin.rpc('workspace_entitlements', { p_workspace: workspaceId });
  if (error || !data) {
    console.error('[billing] entitlements unreadable:', error?.message ?? 'no plan');
    return null;
  }
  const raw = data as unknown as Raw;
  return { plan: raw.plan, subscription: raw.subscription, models: new Set(raw.models), features: new Set(raw.features) };
}

export const hasFeature = (e: Entitlements, f: Feature) => e.features.has(f);

/** Why a model can't be used on this plan, for people. */
export { lockedModelMessage } from '@/lib/ai';

export const FEATURE_NAME: Record<Feature, string> = {
  business_brain: 'Business Brain',
  web_research: 'Research mode',
  file_understanding: 'Files and images in chat',
  image_generation: 'Image generation',
  image_editing: 'Image editing',
  audio: 'Voice and audio',
  video: 'Video',
};

export function lockedFeatureMessage(f: Feature) {
  return `${FEATURE_NAME[f]} isn’t included in this workspace’s plan. A workspace owner or admin can upgrade to use it.`;
}
