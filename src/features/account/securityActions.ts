'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getAuth, requireActiveUser } from '@/server/auth/session';
import { confirmPassword } from '@/server/auth/reauth';
import { recordAccountEvent } from '@/server/security/accountAudit';
import { consume } from '@/server/security/rateLimit';
import { safeNext } from '@/server/security/request';
import type { ActionState } from '@/lib/validation';

const PAGE = '/app/settings/security';
const code = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.');
const uuid = z.string().uuid();
const TOO_MANY = 'Too many attempts. Wait a few minutes and try again.';

/** Second sign-in step: the code from the authenticator app. */
export async function verifyMfaAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const next = safeNext(fd.get('next'));
  const auth = await getAuth();
  if (!auth) redirect('/login');
  if (!auth.mfaPending) redirect(next);
  const parsed = code.safeParse(fd.get('code') ?? '');
  if (!parsed.success) return { errors: { code: parsed.error.issues[0]?.message ?? 'Check the code.' } };
  if (!(await consume('login', 'mfa', auth.user.id))) return { message: TOO_MANY };

  // The factor comes from the Auth server's record of this person, not the form.
  const factor = (auth.user.factors ?? []).find((f) => f.status === 'verified' && f.factor_type === 'totp');
  if (!factor) return { message: 'Two-step verification isn’t set up on this account. Sign in again.' };
  const { error } = await auth.supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: parsed.data });
  if (error) return { errors: { code: 'That code didn’t work. Codes change every 30 seconds; enter the one showing now.' } };
  redirect(next);
}

export type EnrollStart = { factorId: string; qr: string; secret: string } | { error: string };

/** Starts setting up an authenticator app. Nothing is switched on until a code is confirmed. */
export async function startMfaEnrollAction(): Promise<EnrollStart> {
  const { supabase, profile, hasFactor } = await requireActiveUser(PAGE);
  if (hasFactor) return { error: 'Two-step verification is already on.' };
  if (!(await consume('login', 'mfa-enroll', profile.id))) return { error: TOO_MANY };

  // Clear any setup that was started and never finished, so a fresh one can begin.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator app', issuer: 'DAZUVO' });
  if (error || !data) {
    if (error?.code === 'mfa_totp_enroll_not_enabled') return { error: 'Two-step verification isn’t available yet. Ask your DAZUVO administrator.' };
    return { error: 'Setup couldn’t start. Try again.' };
  }
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

/** Finishes setup once the person proves their app produces the right codes. */
export async function confirmMfaEnrollAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile, hasFactor } = await requireActiveUser(PAGE);
  if (hasFactor) return { ok: true, message: 'Two-step verification is on.' };
  const factorId = uuid.safeParse(fd.get('factorId'));
  const parsed = code.safeParse(fd.get('code') ?? '');
  if (!factorId.success) return { message: 'Setup expired. Start again.' };
  if (!parsed.success) return { errors: { code: parsed.error.issues[0]?.message ?? 'Check the code.' } };
  if (!(await consume('login', 'mfa', profile.id))) return { message: TOO_MANY };

  // Only a factor this person started setting up can be confirmed.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  if (!(factors?.all ?? []).some((f) => f.id === factorId.data && f.status !== 'verified')) return { message: 'Setup expired. Start again.' };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factorId.data, code: parsed.data });
  if (error) return { errors: { code: 'That code didn’t match. Check the time on your phone is set automatically, then enter the code showing now.' } };
  await recordAccountEvent(profile.id, 'mfa.enabled');
  revalidatePath(PAGE);
  redirect(`${PAGE}?mfa=on`);
}

/** Turns it off. Needs the password, and a session that has already passed the code step. */
export async function disableMfaAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile, hasFactor, aal } = await requireActiveUser(PAGE);
  if (!hasFactor) return { ok: true, message: 'Two-step verification is off.' };
  if (aal !== 'aal2') return { message: 'Sign in again with your code first.' };
  const check = await confirmPassword(profile.id, profile.email, String(fd.get('password') ?? ''));
  if (check === 'limited') return { message: TOO_MANY };
  if (check === 'wrong') return { errors: { password: 'That password isn’t right.' } };

  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
    if (error) return { message: 'Two-step verification couldn’t be turned off. Try again.' };
  }
  await recordAccountEvent(profile.id, 'mfa.disabled');
  revalidatePath(PAGE);
  redirect(`${PAGE}?mfa=off`);
}

/** Signs out one of the person's other sessions. The database only lets them touch their own. */
export async function revokeSessionAction(fd: FormData) {
  const { supabase, sessionId } = await requireActiveUser(PAGE);
  const id = uuid.safeParse(fd.get('id'));
  if (!id.success) redirect(`${PAGE}?sessions=failed`);
  if (id.data === sessionId) redirect(`${PAGE}?sessions=current`);
  const { data, error } = await supabase.rpc('revoke_my_session', { p_session: id.data });
  revalidatePath(PAGE);
  redirect(`${PAGE}?sessions=${error ? 'failed' : data ? 'revoked' : 'gone'}`);
}

export async function signOutOthersAction() {
  const { supabase, profile } = await requireActiveUser(PAGE);
  const { error } = await supabase.auth.signOut({ scope: 'others' });
  if (error) redirect(`${PAGE}?sessions=failed`);
  await recordAccountEvent(profile.id, 'session.signed_out_others');
  revalidatePath(PAGE);
  redirect(`${PAGE}?sessions=others`);
}
