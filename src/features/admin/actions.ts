'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth/session';
import { createAdminClient } from '@/server/supabase/admin';
import { consume } from '@/server/security/rateLimit';
import { recordAccountEvent } from '@/server/security/accountAudit';
import { newToken } from '@/server/security/tokens';
import { notifyAccessGranted, notifyPlatformInvitation, notifyReactivated, notifySuspended } from '@/server/email/notify';
import { siteUrl } from '@/lib/site';
import { fieldErrors, type ActionState } from '@/lib/validation';

/*
 * Every action re-checks platform admin on the server (requireAdmin), and the
 * database checks it again: RLS policies and SECURITY DEFINER functions both
 * test is_platform_admin(). A hidden form field can't stand in for either.
 */

const uuid = z.uuid();
const back = (fd: FormData, fallback: string) => {
  const v = String(fd.get('back') ?? '');
  return v.startsWith('/admin') && !v.startsWith('//') ? v : fallback;
};
const withParam = (path: string, key: string, value: string) => `${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}`;

// ─────────────────────────── Users ───────────────────────────

const statusSchema = z.object({
  userId: uuid,
  status: z.enum(['active', 'suspended', 'waitlisted', 'pending_verification']),
  reason: z.string().trim().max(500).optional(),
});

export async function setUserStatusAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const target = back(fd, '/admin/users');
  const parsed = statusSchema.safeParse({ userId: fd.get('userId'), status: fd.get('status'), reason: fd.get('reason') || undefined });
  if (!parsed.success) redirect(withParam(target, 'error', 'invalid'));
  const { userId, status, reason } = parsed.data;

  const { data: before } = await supabase.from('profiles').select('account_status').eq('id', userId).maybeSingle();
  const { data: profile, error } = await supabase.rpc('admin_set_account_status', { p_user: userId, p_status: status, p_reason: reason ?? undefined });
  if (error || !profile) {
    const code = ['cannot_change_own_status', 'not_verified', 'not_found', 'invalid_status'].find((c) => error?.message.includes(c)) ?? 'failed';
    redirect(withParam(target, 'error', code));
  }

  // Mirror suspension in Supabase Auth so existing sessions can't refresh.
  const admin = createAdminClient();
  if (admin) {
    await admin.auth.admin.updateUserById(userId, { ban_duration: status === 'suspended' ? '876000h' : 'none' });
  }

  const was = before?.account_status;
  if (status === 'suspended') await notifySuspended(profile.email);
  else if ((status === 'active' || status === 'pending_verification') && was === 'suspended') await notifyReactivated(profile.email, profile.full_name);
  else if (status === 'active' && was === 'waitlisted') await notifyAccessGranted(profile.email, profile.full_name);

  revalidatePath('/admin', 'layout');
  redirect(withParam(target, 'done', status === 'suspended' ? 'suspended' : status === 'waitlisted' ? 'waitlisted' : 'activated'));
}

// ─────────────────────── Registration policy ───────────────────────

const domainRe = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const settingsSchema = z.object({
  mode: z.enum(['open', 'controlled', 'invite_only']),
  registration_enabled: z.boolean(),
  waitlist_enabled: z.boolean(),
  capacity: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 10_000_000), 'Use a whole number, or leave it empty for no limit.'),
  allowed_domains: z
    .string()
    .max(4000)
    .transform((v) =>
      Array.from(
        new Set(
          v
            .split(/[\s,]+/)
            .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
            .filter(Boolean),
        ),
      ),
    )
    .refine((list) => list.length <= 200, 'Use 200 domains or fewer.')
    .refine((list) => list.every((d) => domainRe.test(d)), 'Enter domains like company.com, separated by commas or new lines.'),
  default_cohort: z
    .string()
    .trim()
    .max(60, 'Use 60 characters or fewer.')
    .transform((v) => (v === '' ? null : v)),
});

export async function saveRegistrationSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = settingsSchema.safeParse({
    mode: fd.get('mode'),
    registration_enabled: fd.get('registration_enabled') === 'on',
    waitlist_enabled: fd.get('waitlist_enabled') === 'on',
    capacity: String(fd.get('capacity') ?? ''),
    allowed_domains: String(fd.get('allowed_domains') ?? ''),
    default_cohort: String(fd.get('default_cohort') ?? ''),
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { error } = await supabase.from('registration_settings').update(parsed.data).eq('id', true);
  if (error) return { message: 'Settings couldn’t be saved. Try again.' };
  revalidatePath('/admin', 'layout');
  return { ok: true, message: 'Registration settings saved. They apply to the next sign-up.' };
}

const releaseSchema = z.object({
  count: z.coerce.number().int('Use a whole number.').min(1, 'Release at least one person.').max(500, 'Release up to 500 at a time.'),
  cohort: z
    .string()
    .trim()
    .max(60)
    .transform((v) => (v === '' ? null : v)),
});

export async function releaseWaitlistAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = releaseSchema.safeParse({ count: fd.get('count'), cohort: String(fd.get('cohort') ?? '') });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { data, error } = await supabase.rpc('admin_release_waitlist', { p_count: parsed.data.count, p_cohort: parsed.data.cohort ?? undefined });
  if (error) return { message: 'The waitlist couldn’t be released. Try again.' };
  const released = data ?? [];
  let delivered = 0;
  for (const p of released) {
    const r = await notifyAccessGranted(p.email, p.full_name);
    if (r.delivered) delivered++;
  }
  revalidatePath('/admin', 'layout');
  if (released.length === 0) return { ok: true, message: 'Nobody was waiting in that cohort.' };
  const note =
    delivered === released.length
      ? 'Each person was emailed.'
      : delivered === 0
        ? 'No emails were sent because email delivery isn’t configured or failed. They can sign in now.'
        : `${delivered} of ${released.length} were emailed; the rest can sign in now.`;
  return { ok: true, message: `Released ${released.length} ${released.length === 1 ? 'person' : 'people'} from the waitlist. ${note}` };
}

// ─────────────────────────── Invitations ───────────────────────────

const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .transform((v) => (v === '' ? null : v))
  .refine((v) => v === null || z.email().safeParse(v).success, 'Enter a complete email address.');

const inviteSchema = z
  .object({
    count: z.coerce.number().int('Use a whole number.').min(1, 'Create at least one link.').max(200, 'Create up to 200 links at a time.'),
    label: z.string().trim().max(120, 'Use 120 characters or fewer.').transform((v) => (v === '' ? null : v)),
    email: optionalEmail,
    usage: z.enum(['single', 'limited', 'unlimited']),
    maxUses: z.string().trim(),
    expiresDays: z.string().trim(),
    cohort: z.string().trim().max(60, 'Use 60 characters or fewer.').transform((v) => (v === '' ? null : v)),
    send: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.email && v.count > 1) ctx.addIssue({ code: 'custom', path: ['email'], message: 'Restrict to an email only when creating a single link.' });
    if (v.send && !v.email) ctx.addIssue({ code: 'custom', path: ['email'], message: 'Add an email address to send the invitation.' });
    if (v.usage === 'limited') {
      const n = Number(v.maxUses);
      if (!Number.isInteger(n) || n < 2 || n > 100000) ctx.addIssue({ code: 'custom', path: ['maxUses'], message: 'Use a whole number from 2 to 100,000.' });
    }
    if (v.expiresDays !== '') {
      const d = Number(v.expiresDays);
      if (!Number.isInteger(d) || d < 1 || d > 365) ctx.addIssue({ code: 'custom', path: ['expiresDays'], message: 'Use 1 to 365 days, or leave it empty for no expiry.' });
    }
  });

export type InviteResult = ActionState & { links?: { url: string; hint: string }[]; batchId?: string | null };

export async function createInvitationsAction(_: InviteResult, fd: FormData): Promise<InviteResult> {
  const { supabase, profile } = await requireAdmin();
  const parsed = inviteSchema.safeParse({
    count: fd.get('count') || '1',
    label: String(fd.get('label') ?? ''),
    email: String(fd.get('email') ?? ''),
    usage: fd.get('usage') ?? 'single',
    maxUses: String(fd.get('maxUses') ?? ''),
    expiresDays: String(fd.get('expiresDays') ?? ''),
    cohort: String(fd.get('cohort') ?? ''),
    send: fd.get('send') === 'on',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  if (!(await consume('invite', profile.id))) return { message: 'Too many invitations created in a short time. Wait a few minutes.' };

  const v = parsed.data;
  const maxUses = v.usage === 'single' ? 1 : v.usage === 'limited' ? Number(v.maxUses) : null;
  const expiresAt = v.expiresDays ? new Date(Date.now() + Number(v.expiresDays) * 86_400_000).toISOString() : null;
  const batchId = v.count > 1 ? randomUUID() : null;
  const tokens = Array.from({ length: v.count }, () => newToken());

  const { error } = await supabase.from('invitations').insert(
    tokens.map((t) => ({
      token_hash: t.hash,
      token_hint: t.hint,
      label: v.label,
      email: v.email,
      max_uses: maxUses,
      expires_at: expiresAt,
      cohort: v.cohort,
      batch_id: batchId,
      created_by: profile.id,
    })),
  );
  if (error) return { message: 'The invitations couldn’t be created. Try again.' };

  const links = tokens.map((t) => ({ url: `${siteUrl()}/invite/${t.token}`, hint: t.hint }));
  revalidatePath('/admin/invitations');

  if (v.send && v.email) {
    const r = await notifyPlatformInvitation(v.email, links[0]!.url, expiresAt);
    return {
      ok: true,
      links,
      batchId,
      message: r.delivered
        ? `Invitation sent to ${v.email}. The link is also below.`
        : `The invitation was created but not emailed (${r.reason === 'not_configured' ? 'email delivery isn’t configured' : 'delivery failed'}). Copy the link and send it yourself.`,
    };
  }
  return {
    ok: true,
    links,
    batchId,
    message: `${links.length === 1 ? 'Invitation link' : `${links.length} invitation links`} created. Copy ${links.length === 1 ? 'it' : 'them'} now: links aren’t stored and can’t be shown again.`,
  };
}

export async function revokeInvitationAction(fd: FormData) {
  const { supabase, profile } = await requireAdmin();
  const target = back(fd, '/admin/invitations');
  const id = uuid.safeParse(fd.get('id'));
  const batch = uuid.safeParse(fd.get('batchId'));
  const now = new Date().toISOString();
  if (id.success) {
    await supabase.from('invitations').update({ revoked_at: now, revoked_by: profile.id }).eq('id', id.data).is('revoked_at', null);
  } else if (batch.success) {
    await supabase.from('invitations').update({ revoked_at: now, revoked_by: profile.id }).eq('batch_id', batch.data).is('revoked_at', null);
  } else {
    redirect(withParam(target, 'error', 'invalid'));
  }
  revalidatePath('/admin/invitations');
  redirect(withParam(target, 'done', 'revoked'));
}

// ───────────────────── Two-step verification reset ─────────────────────

/**
 * For someone who has lost their authenticator app. Removes their factors and
 * signs them out everywhere; they sign in with their password and can set it up
 * again. Admins can't reset their own (that would undo the protection).
 */
export async function resetUserMfaAction(fd: FormData) {
  const { profile: me } = await requireAdmin();
  const userId = uuid.safeParse(fd.get('userId'));
  if (!userId.success) redirect('/admin/users?error=invalid');
  const target = `/admin/users/${userId.data}`;
  if (userId.data === me.id) redirect(withParam(target, 'error', 'invalid'));
  const admin = createAdminClient();
  if (!admin) redirect(withParam(target, 'error', 'failed'));
  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId: userId.data });
  if (error) redirect(withParam(target, 'error', 'failed'));
  for (const f of data?.factors ?? []) {
    const { error: delError } = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: userId.data });
    if (delError) redirect(withParam(target, 'error', 'failed'));
  }
  // Sessions waiting for a code would otherwise become full sessions; end them all.
  const { error: endError } = await admin.rpc('end_user_sessions', { p_user: userId.data });
  if (endError) console.error('[admin] sessions not ended after MFA reset', endError.message);
  await recordAccountEvent(me.id, 'mfa.reset_by_admin', {}, userId.data);
  revalidatePath(target);
  redirect(withParam(target, 'done', 'mfa_reset'));
}
