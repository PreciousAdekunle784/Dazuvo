import 'server-only';
import { hasFeature, loadEntitlements, lockedFeatureMessage } from '@/server/billing/entitlements';
import { getSession, type Session } from '@/server/auth/session';
import { createAdminClient } from '@/server/supabase/admin';
import { loadConnections } from './connections';
import { checkWorkspaceQuota } from './usage';
import { reserveCredits } from '@/server/billing/credits';
import type { Quantities } from './pricing';
import { randomUUID } from 'node:crypto';
import { loadAiSettings, providerReady, type AiSettings } from './catalog';
import type { AiConnection, SpeechToTextAdapter, TextToSpeechAdapter } from './types';

type Refusal = { error: { status: number; body: Record<string, string> } };
type Ready<A> = { error?: undefined; session: Session; settings: AiSettings; workspaceId: string | null; connection: AiConnection; adapter: A; model: string };

/**
 * Shared checks for the voice endpoints: a signed-in, active person, a
 * configured service, and the monthly limits of the workspace they're working
 * in (which their voice use is counted against).
 */
async function base(): Promise<Refusal | { session: Session; settings: AiSettings; workspaceId: string }> {
  const session = await getSession();
  if (!session) return { error: { status: 401, body: { error: 'unauthorized' } } };
  if (session.profile.account_status !== 'active') return { error: { status: 403, body: { error: 'forbidden' } } };
  const settings = await loadAiSettings();
  if (!settings) return { error: { status: 503, body: { error: 'not_configured', message: 'Voice isn’t set up on this server.' } } };
  const admin = createAdminClient();
  const current = session.profile.current_workspace_id;
  if (!admin || !current) return { error: { status: 503, body: { error: 'not_configured', message: 'Voice isn’t available right now.' } } };
  // Only a workspace they still belong to.
  const { data } = await admin.from('workspace_members').select('workspace_id').eq('workspace_id', current).eq('user_id', session.profile.id).maybeSingle();
  if (!data) return { error: { status: 403, body: { error: 'forbidden' } } };
  const workspaceId = data.workspace_id;
  const plan = await loadEntitlements(admin, workspaceId);
  if (!plan) return { error: { status: 503, body: { error: 'plan_unavailable', message: 'DAZUVO couldn’t check this workspace’s plan just now. Try again.' } } };
  if (!hasFeature(plan, 'audio')) return { error: { status: 403, body: { error: 'not_in_plan', message: lockedFeatureMessage('audio') } } };
  const quota = await checkWorkspaceQuota(admin, workspaceId);
  if (!quota.ok) return { error: { status: 429, body: { error: 'quota_exceeded', message: quota.message } } };
  return { session, settings, workspaceId };
}

export async function transcriptionContext(): Promise<Refusal | Ready<SpeechToTextAdapter>> {
  const b = await base();
  if ('error' in b) return b;
  const connection = (await loadConnections()).get(b.settings.stt_provider);
  if (!b.settings.dictation_enabled || !providerReady(connection) || !connection.stt || !b.settings.stt_model) {
    return { error: { status: 503, body: { error: 'not_configured', message: 'Voice input isn’t available right now.' } } };
  }
  return { ...b, connection, adapter: connection.stt, model: b.settings.stt_model };
}

export async function speechContext(): Promise<Refusal | Ready<TextToSpeechAdapter>> {
  const b = await base();
  if ('error' in b) return b;
  const connection = (await loadConnections()).get(b.settings.tts_provider);
  if (!b.settings.voice_mode_enabled || !providerReady(connection) || !connection.tts || !b.settings.tts_model || !b.settings.tts_voices.length) {
    return { error: { status: 503, body: { error: 'not_configured', message: 'Spoken replies aren’t available right now.' } } };
  }
  return { ...b, connection, adapter: connection.tts, model: b.settings.tts_model };
}

/**
 * Holds the credits a voice request is expected to cost. The request's log
 * (recordAiEvent with the returned IDs) settles or releases the hold.
 */
export async function holdVoiceCredits(
  ctx: { session: Session; workspaceId: string | null },
  kind: 'transcription' | 'speech',
  estimate: Quantities,
): Promise<Refusal | { requestId: string; reservationId: string | null }> {
  const admin = createAdminClient();
  if (!admin || !ctx.workspaceId) return { error: { status: 503, body: { error: 'not_configured', message: 'Voice isn’t available right now.' } } };
  const requestId = randomUUID();
  const hold = await reserveCredits(admin, { workspaceId: ctx.workspaceId, userId: ctx.session.profile.id, modelId: null, kind, estimate, requestId });
  if (!hold.ok) return { error: { status: hold.status, body: { error: hold.code, reason: hold.reason, message: hold.message, ...(hold.resetsAt && { resets_at: hold.resetsAt }) } } };
  return { requestId, reservationId: hold.reservationId };
}
