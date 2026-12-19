import 'server-only';
import { createAdminClient } from '@/server/supabase/admin';

export type AccountEvent =
  | 'mfa.enabled'
  | 'mfa.disabled'
  | 'mfa.reset_by_admin'
  | 'session.signed_out_others'
  | 'session.signed_out_all'
  | 'password.changed'
  | 'email.change_requested'
  | 'avatar.updated'
  | 'avatar.removed'
  | 'account.exported'
  | 'account.deleted';

/**
 * Records something that happened to an account, decided by the server (never
 * by the client). Written with the service role because people can't write to
 * the audit log themselves; a failure is logged, not shown.
 */
export async function recordAccountEvent(actorId: string, action: AccountEvent, metadata: Record<string, unknown> = {}, targetId = actorId) {
  const admin = createAdminClient();
  if (!admin) return;
  const { error } = await admin
    .from('audit_logs')
    .insert({ actor_id: actorId, scope: 'platform', action, target_type: 'user', target_id: targetId, metadata: metadata as never });
  if (error) console.error('[audit] account event not recorded', action, error.message);
}
