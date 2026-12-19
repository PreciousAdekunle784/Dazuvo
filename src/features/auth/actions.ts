'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/server/supabase/server';
import { createAdminClient } from '@/server/supabase/admin';
import { consume } from '@/server/security/rateLimit';
import { clientIp, safeNext } from '@/server/security/request';
import { getAuth, homeFor } from '@/server/auth/session';
import { notifyDuplicateRegistration, notifyWaitlisted } from '@/server/email/notify';
import { siteUrl } from '@/lib/site';
import {
  TERMS_VERSION,
  emailOnlySchema,
  fieldErrors,
  loginSchema,
  registerSchema,
  resetSchema,
  type ActionState,
} from '@/lib/validation';

const TOO_MANY = 'Too many attempts. Wait a few minutes and try again.';

const policyMessages: Record<string, string> = {
  registration_closed: 'Registration is closed right now.',
  invitation_required: 'DAZUVO is invite-only right now. You need an invitation link to register.',
  invitation_invalid: 'This invitation link is no longer valid. Ask for a new one.',
  domain_not_allowed: 'Early access is limited to approved organisations right now, and this email domain isn’t on the list.',
  capacity_reached: 'Early access is full right now. Try again later.',
};

/**
 * Why this sign-up would be refused, in words, or null. The same database
 * rules back the sign-up trigger, which enforces them regardless. People
 * joining a team skip the pre-check: whether an address has a team invitation
 * is never revealed, so only the database decides for them.
 */
async function policyProblem(
  supabase: Awaited<ReturnType<typeof createClient>>,
  email: string,
  invite?: string,
  joiningTeam = false,
): Promise<string | null> {
  if (joiningTeam) return null;
  const { data: code } = await supabase.rpc('registration_refusal_public', { p_email: email, p_token: invite });
  if (!code) return null;
  return policyMessages[code] ?? 'Registration isn’t available for this address right now.';
}

const TEAM_REFUSED = 'This team invitation is for a different email address, or it has expired. Register with the address it was sent to.';

export async function registerAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const raw = {
    fullName: String(formData.get('fullName') ?? ''),
    email: String(formData.get('email') ?? ''),
    password: String(formData.get('password') ?? ''),
    confirmPassword: String(formData.get('confirmPassword') ?? ''),
    terms: formData.get('terms') ?? undefined,
    invite: String(formData.get('invite') ?? '') || undefined,
  };
  const values = { fullName: raw.fullName, email: raw.email };
  // Set when the person arrived from a workspace invitation link (/join/…).
  const join = safeNext(formData.get('next'), '');
  const joiningTeam = join.startsWith('/join/');
  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  const { fullName, email, password, invite } = parsed.data;

  const ip = await clientIp();
  if (!(await consume('register', 'ip', ip)) || !(await consume('register', 'email', email))) {
    return { message: TOO_MANY, values };
  }

  const supabase = await createClient();
  const problem = await policyProblem(supabase, parsed.data.email, invite, joiningTeam);
  if (problem) return { message: problem, values };

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${siteUrl()}/auth/callback?next=/onboarding`,
      data: {
        full_name: fullName,
        terms_version: TERMS_VERSION,
        ...(invite ? { invite_token: invite } : {}),
        ...(joiningTeam ? { after_verify: join } : {}),
      },
    },
  });

  if (error) {
    if (error.code === 'weak_password') return { errors: { password: 'Choose a stronger password: at least 10 characters with upper- and lower-case letters and a number.' }, values };
    if (error.code === 'email_address_invalid') return { errors: { email: 'This email address can’t be used. Check it and try again.' }, values };
    if (error.code === 'over_email_send_rate_limit' || error.status === 429) return { message: TOO_MANY, values };
    if (error.code === 'signup_disabled') return { message: policyMessages.registration_closed, values };
    // Some Auth configurations report an existing address outright. Respond exactly as
    // for a new sign-up so the form can't be used to discover accounts.
    if (error.code === 'user_already_exists' || error.code === 'email_exists') {
      await notifyDuplicateRegistration(email);
      redirect(`/verify?email=${encodeURIComponent(email)}&sent=1`);
    }
    // A database refusal means the policy changed between the check and the sign-up.
    const again = joiningTeam ? TEAM_REFUSED : await policyProblem(supabase, email, invite);
    console.error('[register] sign-up failed:', error.code, error.message);
    return { message: again ?? 'We couldn’t create your account just now. Try again in a moment.', values };
  }

  // An existing account comes back with no identities. Don't reveal that here;
  // tell the owner of the address by email instead.
  if (data.user && (data.user.identities?.length ?? 0) === 0) {
    await notifyDuplicateRegistration(email);
  }

  // With "Confirm email" switched off in Supabase, the account is confirmed at
  // sign-up (the database has already applied the registration policy) and a
  // session comes back. There's no inbox step: carry on to the account's next page.
  if (data.session && data.user) {
    await afterVerification(data.user.id);
    redirect(joiningTeam ? join : '/onboarding');
  }

  redirect(`/verify?email=${encodeURIComponent(email)}&sent=1`);
}

export async function resendVerificationAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = emailOnlySchema.safeParse({ email: formData.get('email') ?? '' });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { email } = parsed.data;
  const ip = await clientIp();
  if (!(await consume('resend', 'ip', ip)) || !(await consume('resend', 'email', email))) return { message: TOO_MANY, values: { email } };

  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: `${siteUrl()}/auth/callback?next=/onboarding` },
  });
  if (error && (error.status === 429 || error.code === 'over_email_send_rate_limit')) {
    return { message: 'A link was sent to this address moments ago. Wait a minute, then request another.', values: { email } };
  }
  if (error) console.error('[resend] failed:', error.code, error.message);
  // Same answer whether or not an account is waiting, so addresses can't be probed.
  return { ok: true, message: `If ${email} has an account waiting for confirmation, a new link is on its way. It expires in 1 hour.`, values: { email } };
}

export async function loginAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get('email') ?? '',
    password: formData.get('password') ?? '',
    next: formData.get('next') ?? undefined,
  });
  const values = { email: String(formData.get('email') ?? '') };
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  const { email, password, next } = parsed.data;

  const ip = await clientIp();
  if (!(await consume('login', 'ip', ip)) || !(await consume('login', 'email', email))) return { message: TOO_MANY, values };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === 'email_not_confirmed') redirect(`/verify?email=${encodeURIComponent(email)}&unverified=1`);
    if (error.code === 'user_banned') redirect('/suspended');
    if (error.status === 429) return { message: TOO_MANY, values };
    if (error.code !== 'invalid_credentials') console.error('[login] failed:', error.code, error.message);
    return { message: 'That email and password don’t match an account. Check them and try again.', values };
  }

  // Two-step verification: the password is only half of it. The database keeps
  // this session out of everything until the code is entered.
  if ((data.user.factors ?? []).some((f) => f.status === 'verified')) {
    redirect(next ? `/mfa?next=${encodeURIComponent(safeNext(next))}` : '/mfa');
  }

  const { data: profile } = await supabase.from('profiles').select('account_status').eq('id', data.user.id).maybeSingle();
  if (!profile) return { message: 'Your account isn’t fully set up. Contact support.', values };
  if (profile.account_status !== 'active') redirect(homeFor(profile));
  redirect(safeNext(next));
}

export async function forgotPasswordAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = emailOnlySchema.safeParse({ email: formData.get('email') ?? '' });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { email } = parsed.data;
  const ip = await clientIp();
  if (!(await consume('recover', 'ip', ip)) || !(await consume('recover', 'email', email))) return { message: TOO_MANY, values: { email } };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${siteUrl()}/auth/callback?next=/reset-password` });
  if (error && error.status === 429) return { message: TOO_MANY, values: { email } };
  if (error) console.error('[recover] failed:', error.code, error.message);
  return { ok: true, message: `If ${email} belongs to an account, we’ve sent a link to reset the password. It expires in 1 hour.`, values: { email } };
}

export async function resetPasswordAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = resetSchema.safeParse({
    password: formData.get('password') ?? '',
    confirmPassword: formData.get('confirmPassword') ?? '',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const auth = await getAuth();
  if (!auth) return { message: 'Your reset link has expired. Request a new one to continue.' };
  if (auth.mfaPending) redirect('/mfa?next=/reset-password');
  const { supabase } = auth;

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === 'same_password') return { errors: { password: 'Choose a password you haven’t used for this account.' } };
    if (error.code === 'weak_password') return { errors: { password: 'Choose a stronger password.' } };
    if (error.code === 'reauthentication_needed') return { message: 'Your reset link has expired. Request a new one to continue.' };
    console.error('[reset] failed:', error.code, error.message);
    return { message: 'We couldn’t update your password. Request a new reset link and try again.' };
  }
  // End every session, including the one-time recovery session, so whoever had
  // the old password is signed out everywhere and the owner signs in afresh.
  await supabase.auth.signOut({ scope: 'global' });
  redirect('/login?reset=1');
}

const OTP_TYPES = ['email', 'signup', 'recovery', 'email_change', 'invite', 'magiclink'] as const;
type OtpType = (typeof OTP_TYPES)[number];

/** Completes an email link. Runs on a button press so mail scanners can't spend the link. */
export async function confirmEmailLinkAction(formData: FormData): Promise<void> {
  const tokenHash = String(formData.get('token_hash') ?? '');
  const rawType = String(formData.get('type') ?? 'email');
  const type: OtpType = (OTP_TYPES as readonly string[]).includes(rawType) ? (rawType as OtpType) : 'email';
  const next = safeNext(formData.get('next'), type === 'recovery' ? '/reset-password' : '/onboarding');

  if (!tokenHash || tokenHash.length > 200) redirect(type === 'recovery' ? '/forgot-password?error=link' : '/verify?error=link');

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  // With secure email change, the first of the two links is accepted without
  // returning a user: the change completes when the other link is opened.
  if (type === 'email_change') {
    if (error) redirect('/app/profile?email=link');
    redirect(data.user && !data.user.new_email ? '/app/profile?email=updated' : '/app/profile?email=partial');
  }
  if (error || !data.user) {
    redirect(type === 'recovery' ? '/forgot-password?error=link' : '/verify?error=link');
  }

  if (type === 'recovery') redirect('/reset-password');

  await afterVerification(data.user.id);
  const after = safeNext(data.user.user_metadata?.after_verify, '');
  redirect(after.startsWith('/join/') ? after : next);
}

/** Sends the waitlist confirmation once, then routes by account status. */
async function afterVerification(userId: string): Promise<never | void> {
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from('profiles')
    .select('account_status, email, full_name, waitlist_notified_at, onboarding_completed_at')
    .eq('id', userId)
    .maybeSingle();
  if (!profile) return;
  if (profile.account_status === 'waitlisted') {
    if (!profile.waitlist_notified_at) {
      const result = await notifyWaitlisted(profile.email, profile.full_name);
      const admin = createAdminClient();
      if (result.delivered && admin) {
        await admin.from('profiles').update({ waitlist_notified_at: new Date().toISOString() }).eq('id', userId);
      }
    }
    redirect('/waitlist');
  }
  if (profile.account_status === 'active' && profile.onboarding_completed_at) redirect('/app');
}

export async function completeCodeExchange(userId: string) {
  await afterVerification(userId);
}
