'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser, canManageWorkspace } from '@/server/auth/session';
import { currentWorkspace } from '@/server/workspace';
import { consume } from '@/server/security/rateLimit';
import { siteUrl } from '@/lib/site';
import { AUTO, selectionAvailable } from '@/lib/ai';
import { loadCatalog } from '@/server/ai/provider';
import { confirmPassword } from '@/server/auth/reauth';
import { recordAccountEvent } from '@/server/security/accountAudit';
import { emailOnlySchema, fieldErrors, password, text, workspaceNameSchema, type ActionState } from '@/lib/validation';

const profileSchema = z.object({
  firstName: z.string().trim().min(1, 'Enter your first name.').max(60, 'Use 60 characters or fewer.'),
  lastName: z.string().trim().max(60, 'Use 60 characters or fewer.'),
  displayName: z.string().trim().max(60, 'Use 60 characters or fewer.'),
  role: text(120),
  bio: z.string().trim().max(280, 'Use 280 characters or fewer.'),
});

export async function saveProfileAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireActiveUser('/app/profile');
  const parsed = profileSchema.safeParse({
    firstName: fd.get('firstName') ?? '',
    lastName: fd.get('lastName') ?? '',
    displayName: fd.get('displayName') ?? '',
    role: fd.get('role') ?? '',
    bio: fd.get('bio') ?? '',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  // The full name is always the first and last name together, so the two can't disagree.
  const { error } = await supabase
    .from('profiles')
    .update({
      first_name: v.firstName,
      last_name: v.lastName || null,
      full_name: `${v.firstName} ${v.lastName}`.trim().slice(0, 120),
      display_name: v.displayName || null,
      professional_role: v.role ?? null,
      bio: v.bio || null,
    })
    .eq('id', profile.id);
  if (error) return { message: 'Your profile couldn’t be saved. Try again.' };
  revalidatePath('/app', 'layout');
  return { ok: true, message: 'Profile saved.' };
}

const passwordSchema = z
  .object({ current: z.string().min(1, 'Enter your current password.').max(128), password, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'The passwords don’t match.' })
  .refine((v) => v.password !== v.current, { path: ['password'], message: 'Choose a password you haven’t used here.' });

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireActiveUser('/app/settings/security');
  const parsed = passwordSchema.safeParse({ current: fd.get('current') ?? '', password: fd.get('password') ?? '', confirmPassword: fd.get('confirmPassword') ?? '' });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  // Re-authenticate before changing the password, so an unattended session can't lock the owner out.
  const check = await confirmPassword(profile.id, profile.email, parsed.data.current);
  if (check === 'limited') return { message: 'Too many attempts. Wait a few minutes and try again.' };
  if (check === 'wrong') return { errors: { current: 'That password isn’t right.' } };

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === 'weak_password') return { errors: { password: 'Choose a stronger password.' } };
    if (error.code === 'same_password') return { errors: { password: 'Choose a password you haven’t used here.' } };
    return { message: 'Your password couldn’t be changed. Try again.' };
  }
  await supabase.auth.signOut({ scope: 'others' });
  await recordAccountEvent(profile.id, 'password.changed');
  return { ok: true, message: 'Password changed. Other devices have been signed out.' };
}

export async function changeEmailAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireActiveUser('/app/settings/security');
  const parsed = emailOnlySchema.safeParse({ email: fd.get('email') ?? '' });
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: { email: String(fd.get('email') ?? '') } };
  if (parsed.data.email === profile.email) return { errors: { email: 'That’s already your email address.' } };
  if (!(await consume('resend', 'email-change', profile.id))) return { message: 'Too many requests. Wait a few minutes and try again.' };

  const { error } = await supabase.auth.updateUser(
    { email: parsed.data.email },
    { emailRedirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent('/app/profile?email=updated')}` },
  );
  if (error) {
    if (error.code === 'email_exists') return { errors: { email: 'That address can’t be used. Try another.' } };
    if (error.code === 'over_email_send_rate_limit') return { message: 'Too many emails sent. Wait a few minutes and try again.' };
    return { message: 'The change couldn’t be started. Try again.' };
  }
  await recordAccountEvent(profile.id, 'email.change_requested');
  return {
    ok: true,
    message: `We’ve sent confirmation links to ${profile.email} and ${parsed.data.email}. Your address changes once both are opened.`,
  };
}

export async function signOutEverywhereAction() {
  const { supabase, profile } = await requireActiveUser('/app/settings/security');
  await recordAccountEvent(profile.id, 'session.signed_out_all');
  await supabase.auth.signOut({ scope: 'global' });
  redirect('/login?signedout=1');
}

export async function renameWorkspaceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const session = await requireActiveUser('/app/settings/security');
  const current = await currentWorkspace(session);
  if (!current || !canManageWorkspace(current.role)) return { message: 'Only owners and admins can rename the workspace.' };
  const parsed = workspaceNameSchema.safeParse(fd.get('name') ?? '');
  if (!parsed.success) return { errors: { name: parsed.error.issues[0]?.message ?? 'Check the name.' } };
  const { error } = await session.supabase.from('workspaces').update({ name: parsed.data }).eq('id', current.workspace.id);
  if (error) return { message: 'The workspace couldn’t be renamed. Try again.' };
  revalidatePath('/app', 'layout');
  return { ok: true, message: 'Workspace renamed.' };
}

export async function createWorkspaceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireActiveUser('/app/settings/security');
  const parsed = workspaceNameSchema.safeParse(fd.get('name') ?? '');
  if (!parsed.success) return { errors: { name: parsed.error.issues[0]?.message ?? 'Check the name.' } };
  const { data, error } = await supabase.rpc('create_workspace', { p_name: parsed.data });
  if (error || !data) {
    if (error?.message.includes('workspace_limit')) return { message: 'You can own up to 5 workspaces during early access.' };
    return { message: 'The workspace couldn’t be created. Try again.' };
  }
  await supabase.from('profiles').update({ current_workspace_id: data }).eq('id', profile.id);
  redirect('/app?created=1');
}

const aiPrefsSchema = z.object({
  preferredModel: z.string().max(40).optional(),
  responseStyle: z.enum(['balanced', 'direct', 'detailed', 'friendly', 'formal']),
  responseLength: z.enum(['auto', 'short', 'long']),
  brainDefault: z.boolean(),
  voiceName: z.string().max(60).optional(),
  speakReplies: z.boolean(),
  dictationAutosend: z.boolean(),
  voiceAutoEnd: z.boolean(),
});

/**
 * Saves AI and voice preferences. Choices are checked against what this
 * deployment actually offers (on the server), so a stale or forged form can't
 * select a model or voice that isn't available. Settings for services that
 * aren't switched on are left as they are.
 */
export async function saveAiPrefsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireActiveUser('/app/settings/ai');
  const parsed = aiPrefsSchema.safeParse({
    preferredModel: fd.get('preferredModel')?.toString() || undefined,
    responseStyle: fd.get('responseStyle') ?? 'balanced',
    responseLength: fd.get('responseLength') ?? 'auto',
    brainDefault: fd.get('brainDefault') === 'on',
    voiceName: fd.get('voiceName')?.toString() || undefined,
    speakReplies: fd.get('speakReplies') === 'on',
    dictationAutosend: fd.get('dictationAutosend') === 'on',
    voiceAutoEnd: fd.get('voiceAutoEnd') === 'on',
  });
  if (!parsed.success) return { message: 'Those settings couldn’t be saved. Reload the page and try again.' };
  const v = parsed.data;
  const catalog = await loadCatalog(supabase, profile);

  const update: {
    response_style: string;
    response_length: string;
    brain_default?: boolean;
    preferred_model?: string;
    voice_name?: string;
    speak_replies?: boolean;
    dictation_autosend?: boolean;
    voice_auto_end?: boolean;
  } = { response_style: v.responseStyle, response_length: v.responseLength };
  // Only offered when the plan includes the Business Brain; otherwise left as it is.
  if (catalog.features.includes('business_brain')) update.brain_default = v.brainDefault;
  if (catalog.connected && v.preferredModel) {
    if (!selectionAvailable(catalog, v.preferredModel)) return { errors: { preferredModel: 'That model isn’t available. Choose another.' } };
    update.preferred_model = v.preferredModel === AUTO ? AUTO : v.preferredModel;
  }
  if (catalog.voice.dictation) update.dictation_autosend = v.dictationAutosend;
  if (catalog.voice.voiceMode) {
    if (v.voiceName && !catalog.voice.voices.includes(v.voiceName)) return { errors: { voiceName: 'That voice isn’t available. Choose another.' } };
    if (v.voiceName) update.voice_name = v.voiceName;
    update.speak_replies = v.speakReplies;
    update.voice_auto_end = v.voiceAutoEnd;
  }
  const { error } = await supabase.from('profiles').update(update).eq('id', profile.id);
  if (error) return { message: 'Your settings couldn’t be saved. Try again.' };
  revalidatePath('/app', 'layout');
  return { ok: true, message: 'Settings saved.' };
}
