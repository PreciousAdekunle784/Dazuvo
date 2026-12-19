'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser, requireWorkspace, canManageWorkspace } from '@/server/auth/session';
import { consume } from '@/server/security/rateLimit';
import { newToken } from '@/server/security/tokens';
import { notifyWorkspaceInvitation } from '@/server/email/notify';
import { siteUrl } from '@/lib/site';
import type { ActionState } from '@/lib/validation';

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.')),
  role: z.enum(['member', 'admin']),
});

export type InviteState = ActionState & { link?: string; delivered?: boolean };

export async function inviteTeammateAction(_: InviteState, fd: FormData): Promise<InviteState> {
  const parsed = inviteSchema.safeParse({ email: fd.get('email') ?? '', role: fd.get('role') || 'member' });
  if (!parsed.success) return { errors: { email: parsed.error.issues[0]!.message } };
  const { supabase, workspace, role, profile } = await requireWorkspace();
  if (!canManageWorkspace(role)) return { message: 'Only workspace owners and admins can invite people.' };
  if (parsed.data.role === 'admin' && role !== 'owner') return { message: 'Only the workspace owner can invite admins.' };
  if (parsed.data.email === profile.email) return { errors: { email: 'That’s your own email address.' } };
  if (!(await consume('teamInvite', profile.id))) return { message: 'Too many invitations in a short time. Try again later.' };

  const { token, hash } = newToken();
  const { error } = await supabase.from('workspace_invitations').insert({
    workspace_id: workspace.id,
    email: parsed.data.email,
    role: parsed.data.role,
    token_hash: hash,
    invited_by: profile.id,
  });
  if (error) return { message: 'The invitation couldn’t be created. Try again.' };

  const link = `${siteUrl()}/join/${token}`;
  const result = await notifyWorkspaceInvitation(parsed.data.email, workspace.name, profile.full_name || profile.email, link);
  revalidatePath('/app/workspace/members');
  return result.delivered
    ? { ok: true, delivered: true, message: `Invitation sent to ${parsed.data.email}.` }
    : {
        ok: true,
        delivered: false,
        link,
        message:
          result.reason === 'not_configured'
            ? `Email isn’t configured on this deployment, so nothing was sent. Share this link with ${parsed.data.email} yourself. It works once and expires in 14 days.`
            : `The email to ${parsed.data.email} couldn’t be sent. Share this link with them instead. It works once and expires in 14 days.`,
      };
}

export async function revokeTeamInviteAction(fd: FormData) {
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  const { supabase, workspace, role } = await requireWorkspace();
  if (!canManageWorkspace(role)) return;
  await supabase.from('workspace_invitations').update({ revoked_at: new Date().toISOString() }).eq('id', id.data).eq('workspace_id', workspace.id);
  revalidatePath('/app/workspace/members');
}

export async function setMemberRoleAction(fd: FormData) {
  const userId = z.uuid().safeParse(fd.get('userId'));
  const newRole = z.enum(['member', 'admin']).safeParse(fd.get('role'));
  if (!userId.success || !newRole.success) return;
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.rpc('set_member_role', { p_workspace: workspace.id, p_user: userId.data, p_role: newRole.data });
  if (error) redirect('/app/workspace/members?error=role');
  revalidatePath('/app/workspace/members');
}

export async function removeMemberAction(fd: FormData) {
  const userId = z.uuid().safeParse(fd.get('userId'));
  if (!userId.success) return;
  const { supabase, workspace, profile } = await requireWorkspace();
  const { error } = await supabase.rpc('remove_member', { p_workspace: workspace.id, p_user: userId.data });
  if (error) redirect('/app/workspace/members?error=remove');
  if (userId.data === profile.id) redirect('/app');
  revalidatePath('/app/workspace/members');
}

export async function acceptTeamInviteAction(fd: FormData) {
  const token = String(fd.get('token') ?? '').slice(0, 128);
  const { supabase } = await requireActiveUser(`/join/${token}`);
  const { error } = await supabase.rpc('accept_workspace_invitation', { p_token: token });
  if (error) {
    const code = ['invitation_used', 'invitation_expired', 'invitation_wrong_account'].find((c) => error.message.includes(c)) ?? 'invitation_invalid';
    redirect(`/join/${encodeURIComponent(token)}?error=${code}`);
  }
  revalidatePath('/app', 'layout');
  redirect('/app?joined=1');
}
