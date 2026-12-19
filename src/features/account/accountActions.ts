'use server';

import { redirect } from 'next/navigation';
import { requireActiveUser } from '@/server/auth/session';
import { confirmPassword } from '@/server/auth/reauth';
import { createAdminClient } from '@/server/supabase/admin';
import { recordAccountEvent } from '@/server/security/accountAudit';
import { deleteWorkspaceCompletely } from '@/server/workspaceDeletion';
import { AVATAR_BUCKET } from '@/server/storage/avatar';
import type { ActionState } from '@/lib/validation';

export type DeletionCheck = {
  shared: { id: string; name: string; members: number }[];
  paid: { id: string; name: string }[];
  solo: { id: string; name: string }[];
};

/**
 * Permanently deletes the signed-in person's account. Refused while they own a
 * workspace other people are in (ownership must move first) or one with a paid
 * plan, and for the last platform administrator. Workspaces they own alone are
 * deleted with the account. Nothing is reported as deleted until Supabase Auth
 * confirms it.
 */
export async function deleteAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireActiveUser('/app/profile');
  if (String(fd.get('confirm') ?? '').trim() !== 'DELETE') return { errors: { confirm: 'Type DELETE in capitals to confirm.' } };
  const check = await confirmPassword(profile.id, profile.email, String(fd.get('password') ?? ''));
  if (check === 'limited') return { message: 'Too many attempts. Wait a few minutes and try again.' };
  if (check === 'wrong') return { errors: { password: 'That password isn’t right.' } };

  const admin = createAdminClient();
  if (!admin) return { message: 'Account deletion isn’t available right now. Contact support.' };

  const { data, error } = await supabase.rpc('account_deletion_check');
  if (error || !data) return { message: 'Your account couldn’t be checked for deletion. Try again.' };
  const blockers = data as unknown as DeletionCheck;
  if (blockers.shared.length) return { message: `Transfer ownership of ${blockers.shared.map((w) => w.name).join(', ')} first, or remove its other members.` };
  if (blockers.paid.length) return { message: `Cancel the paid plan on ${blockers.paid.map((w) => w.name).join(', ')} first.` };

  if (profile.platform_role === 'admin') {
    const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('platform_role', 'admin').eq('account_status', 'active');
    if ((count ?? 0) <= 1) return { message: 'You’re the only platform administrator. Make someone else an administrator first.' };
  }

  for (const w of blockers.solo) {
    if (!(await deleteWorkspaceCompletely(admin, w.id))) return { message: `The workspace ${w.name} couldn’t be deleted, so your account wasn’t either. Try again.` };
  }

  await recordAccountEvent(profile.id, 'account.deleted', { workspaces_deleted: blockers.solo.length });
  const { error: delError } = await admin.auth.admin.deleteUser(profile.id);
  if (delError) {
    console.error('[account] deletion failed', delError.message);
    return {
      message: blockers.solo.length
        ? 'The workspaces you owned alone were deleted, but your account couldn’t be. Try again, or contact support.'
        : 'Your account couldn’t be deleted. Try again, or contact support.',
    };
  }
  if (profile.avatar_path) await admin.storage.from(AVATAR_BUCKET).remove([profile.avatar_path]);
  // The sessions went with the account; this clears this browser's cookies.
  await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  redirect('/login?deleted=1');
}
