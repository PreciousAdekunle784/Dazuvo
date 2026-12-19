'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth/session';
import { fieldErrors, type ActionState } from '@/lib/validation';

/*
 * Plans, what they include, and administrators' grants of a plan to a workspace.
 * Each action re-checks platform admin on the server; RLS checks it again, and
 * triggers write every change to the audit log.
 */

const changed = (workspaceId?: string) => {
  revalidatePath('/admin/billing');
  if (workspaceId) revalidatePath(`/admin/workspaces/${workspaceId}`);
  revalidatePath('/app', 'layout');
};

/** A whole number of credits, at least 1. */
const credits = (per: string, max: number) =>
  z.coerce
    .number('Enter a number of credits.')
    .int('Use a whole number of credits.')
    .min(1, `Allow at least 1 credit ${per}.`)
    .max(max, `Use at most ${max.toLocaleString('en-US')} credits ${per}.`);

const planSchema = z
  .object({
    id: z.uuid().optional(),
    key: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/, 'Use 2–40 lower-case letters, digits, hyphens or underscores.').optional(),
    tier: z.enum(['free', 'paid']).optional(),
    name: z.string().trim().min(1, 'Give the plan a name.').max(60, 'Use 60 characters or fewer.'),
    description: z.string().trim().max(300, 'Use 300 characters or fewer.'),
    active: z.boolean(),
    is_default: z.boolean(),
    price_amount: z
      .string()
      .trim()
      .transform((v) => (v === '' ? null : Number(v)))
      .refine((v) => v === null || (Number.isFinite(v) && v > 0 && v <= 1_000_000 && Math.round(v * 100) === v * 100), 'Enter an amount above 0 with at most 2 decimal places, or leave it empty.'),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .transform((v) => (v === '' ? null : v))
      .refine((v) => v === null || /^[A-Z]{3}$/.test(v), 'Use a three-letter currency code, such as NGN or USD.'),
    billing_interval: z
      .string()
      .transform((v) => (v === '' ? null : v))
      .refine((v) => v === null || v === 'month' || v === 'year', 'Choose monthly or yearly.'),
    models: z.array(z.uuid()).max(200),
    features: z.array(z.string().regex(/^[a-z][a-z0-9_]{1,39}$/)).max(100),
    hourly_credits: credits('an hour', 100_000_000),
    monthly_credits: credits('a month', 2_000_000_000),
    purchased_past_hourly: z.boolean(),
    consumption_order: z.enum(['included', 'purchased'], 'Choose which credits are used first.'),
  })
  .superRefine((v, ctx) => {
    const priced = [v.price_amount, v.currency, v.billing_interval].filter((x) => x !== null).length;
    if (priced > 0 && priced < 3) ctx.addIssue({ code: 'custom', path: ['price_amount'], message: 'Enter the price, its currency and how often it’s charged, or leave all three empty.' });
  });

export async function savePlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireAdmin();
  const parsed = planSchema.safeParse({
    id: fd.get('id') || undefined,
    key: fd.get('key') || undefined,
    tier: fd.get('tier') || undefined,
    name: fd.get('name') ?? '',
    description: fd.get('description') ?? '',
    active: fd.get('active') === 'on',
    is_default: fd.get('is_default') === 'on',
    price_amount: fd.get('price_amount') ?? '',
    currency: fd.get('currency') ?? '',
    billing_interval: fd.get('billing_interval') ?? '',
    models: fd.getAll('models'),
    features: fd.getAll('features'),
    hourly_credits: fd.get('hourly_credits') ?? '',
    monthly_credits: fd.get('monthly_credits') ?? '',
    purchased_past_hourly: fd.get('purchased_past_hourly') === 'on',
    consumption_order: fd.get('consumption_order') ?? '',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;

  // The tier is fixed once a plan exists; read it to apply the tier's rules.
  let tier = v.tier;
  if (v.id) {
    const { data: existing } = await supabase.from('subscription_plans').select('tier, is_default').eq('id', v.id).maybeSingle();
    if (!existing) return { message: 'That plan wasn’t found.' };
    tier = existing.tier as 'free' | 'paid';
    if (existing.is_default && !v.is_default) return { errors: { is_default: 'Make another free plan the default instead.' } };
  } else if (!v.key || !tier) {
    const errs: Record<string, string> = {};
    if (!v.key) errs.key = 'Give the plan an ID.';
    if (!tier) errs.tier = 'Choose free or paid.';
    return { errors: errs };
  }
  if (tier === 'free' && v.price_amount !== null) return { errors: { price_amount: 'A free plan has no price.' } };
  if (tier === 'paid' && v.is_default) return { errors: { is_default: 'Only a free plan can be the default.' } };

  const row = {
    name: v.name,
    description: v.description,
    active: v.active || v.is_default,
    price_amount: v.price_amount,
    currency: v.currency,
    billing_interval: v.billing_interval,
    updated_by: profile.id,
  };
  // One default at a time: the current one stops being the default first.
  if (v.is_default) await supabase.from('subscription_plans').update({ is_default: false, updated_by: profile.id }).eq('is_default', true).neq('id', v.id ?? '00000000-0000-0000-0000-000000000000');
  const saved = v.id
    ? await supabase.from('subscription_plans').update({ ...row, is_default: v.is_default }).eq('id', v.id).select('id').single()
    : await supabase.from('subscription_plans').insert({ ...row, key: v.key!, tier: tier!, is_default: v.is_default }).select('id').single();
  if (saved.error || !saved.data) {
    if (saved.error?.code === '23505') return { errors: { key: 'Another plan has that ID.' } };
    return { message: 'The plan couldn’t be saved. Try again.' };
  }
  const planId = saved.data.id;

  // What the plan includes: exactly the boxes ticked.
  const models = [...new Set(v.models)];
  const features = [...new Set(v.features)];
  const dropModels = supabase.from('plan_model_entitlements').delete().eq('plan_id', planId);
  const dropFeatures = supabase.from('plan_feature_entitlements').delete().eq('plan_id', planId);
  const [m1, f1] = await Promise.all([
    models.length ? dropModels.not('model_id', 'in', `(${models.join(',')})`) : dropModels,
    features.length ? dropFeatures.not('feature_key', 'in', `(${features.join(',')})`) : dropFeatures,
  ]);
  const [m2, f2] = await Promise.all([
    models.length ? supabase.from('plan_model_entitlements').upsert(models.map((model_id) => ({ plan_id: planId, model_id })), { onConflict: 'plan_id,model_id', ignoreDuplicates: true }) : { error: null },
    features.length ? supabase.from('plan_feature_entitlements').upsert(features.map((feature_key) => ({ plan_id: planId, feature_key })), { onConflict: 'plan_id,feature_key', ignoreDuplicates: true }) : { error: null },
  ]);
  if (m1.error || f1.error || m2.error || f2.error) return { message: 'The plan was saved, but what it includes couldn’t be updated. Try again.' };
  // Its allowances.
  const { error: pe } = await supabase.from('usage_policies').upsert({
    plan_id: planId,
    hourly_credits: v.hourly_credits,
    monthly_credits: v.monthly_credits,
    purchased_past_hourly: v.purchased_past_hourly,
    consumption_order: v.consumption_order === 'included' ? ['included', 'purchased'] : ['purchased', 'included'],
    updated_by: profile.id,
    updated_at: new Date().toISOString(),
  });
  if (pe) return { message: 'The plan was saved, but its allowances couldn’t be updated. Try again.' };
  changed();
  return { ok: true, message: v.id ? 'Plan saved. It applies from the next request.' : `${v.name} added.` };
}

export async function deletePlanAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  // The default plan and plans with subscriptions are refused by the database.
  await supabase.from('subscription_plans').delete().eq('id', id.data);
  changed();
}

const settingsSchema = z.object({
  past_due_grace_days: z.coerce.number().int('Use a whole number of days.').min(0, 'Use 0 to 30 days.').max(30, 'Use 0 to 30 days.'),
});

export async function saveBillingSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireAdmin();
  const parsed = settingsSchema.safeParse({ past_due_grace_days: fd.get('past_due_grace_days') });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { error } = await supabase.from('billing_settings').update({ ...parsed.data, updated_by: profile.id }).eq('id', true);
  if (error) return { message: 'The settings couldn’t be saved. Try again.' };
  changed();
  return { ok: true, message: 'Settings saved.' };
}

const grantSchema = z.object({
  workspace_id: z.uuid(),
  plan_id: z.uuid('Choose a plan.'),
  ends_on: z
    .string()
    .transform((v) => (v === '' ? null : v))
    .refine((v) => v === null || (/^\d{4}-\d{2}-\d{2}$/.test(v) && Date.parse(`${v}T23:59:59Z`) > Date.now()), 'Choose a date after today, or leave it empty for no end.'),
  notes: z.string().trim().min(1, 'Say why, for the audit log.').max(300, 'Use 300 characters or fewer.'),
});

/** Gives a workspace a plan without payment (a pilot, a partner, testing). Replaces an earlier grant. */
export async function grantPlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireAdmin();
  const parsed = grantSchema.safeParse({ workspace_id: fd.get('workspace_id'), plan_id: fd.get('plan_id') ?? '', ends_on: fd.get('ends_on') ?? '', notes: fd.get('notes') ?? '' });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const { data: plan } = await supabase.from('subscription_plans').select('id, name, is_default').eq('id', v.plan_id).maybeSingle();
  if (!plan) return { errors: { plan_id: 'Choose a plan.' } };
  if (plan.is_default) return { errors: { plan_id: 'Every workspace has the default plan already. To return a workspace to it, end its grant.' } };

  const { data: live } = await supabase.from('workspace_subscriptions').select('id, source').eq('workspace_id', v.workspace_id).in('status', ['incomplete', 'trialing', 'active', 'past_due']).maybeSingle();
  if (live?.source === 'payment') return { message: 'This workspace pays for its plan. Change it through its payment subscription, not a grant.' };
  const now = new Date().toISOString();
  if (live) await supabase.from('workspace_subscriptions').update({ status: 'canceled', canceled_at: now, ended_at: now, updated_by: profile.id }).eq('id', live.id);
  const { error } = await supabase.from('workspace_subscriptions').insert({
    workspace_id: v.workspace_id,
    plan_id: v.plan_id,
    status: 'active',
    source: 'admin_grant',
    current_period_start: now,
    current_period_end: v.ends_on ? new Date(`${v.ends_on}T23:59:59Z`).toISOString() : null,
    notes: v.notes,
    created_by: profile.id,
    updated_by: profile.id,
  });
  if (error) return { message: 'The plan couldn’t be given. Try again.' };
  changed(v.workspace_id);
  return { ok: true, message: `${plan.name} given. It applies from the next request.` };
}

/** Ends an administrator's grant; the workspace returns to the default plan. */
export async function endGrantAction(fd: FormData) {
  const { supabase, profile } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('id'));
  const ws = z.uuid().safeParse(fd.get('workspace_id'));
  if (!id.success || !ws.success) return;
  const now = new Date().toISOString();
  await supabase.from('workspace_subscriptions').update({ status: 'canceled', canceled_at: now, ended_at: now, updated_by: profile.id }).eq('id', id.data).eq('source', 'admin_grant');
  changed(ws.data);
}

// ─────────────────────────── Credit weights ───────────────────────────

const rate = z.coerce.number('Enter a number.').min(0, 'Use 0 or more.').max(1_000_000, 'Use at most 1,000,000.');
const weightsSchema = z.object({
  id: z.uuid().optional(),
  model_id: z.uuid('Choose a model.').optional(),
  per_1k_input: rate,
  per_1k_output: rate,
  per_image: rate,
  per_audio_minute: rate,
  per_1k_characters: rate,
  per_video_second: rate,
  minimum: z.coerce.number('Enter a number.').int('Use a whole number.').min(0, 'Use 0 or more.').max(1_000_000, 'Use at most 1,000,000.'),
});

/** Saves the default weights (no model) or one model's own. */
export async function saveWeightsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireAdmin();
  const field = (k: string) => fd.get(k) ?? '';
  const parsed = weightsSchema.safeParse({
    id: fd.get('id') || undefined,
    model_id: fd.get('model_id') || undefined,
    per_1k_input: field('per_1k_input'),
    per_1k_output: field('per_1k_output'),
    per_image: field('per_image'),
    per_audio_minute: field('per_audio_minute'),
    per_1k_characters: field('per_1k_characters'),
    per_video_second: field('per_video_second'),
    minimum: field('minimum'),
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { id, ...v } = parsed.data;
  const row = { ...v, updated_by: profile.id, updated_at: new Date().toISOString() };
  const { error } = id
    ? await supabase.from('model_usage_weights').update(row).eq('id', id)
    : fd.get('scope') === 'model' && !v.model_id
      ? { error: { code: 'model' } }
      : await supabase.from('model_usage_weights').insert(row);
  if (error) {
    if (error.code === 'model') return { errors: { model_id: 'Choose a model.' } };
    if (error.code === '23505') return { errors: { model_id: 'That model has its own weights already. Change them below.' } };
    return { message: 'The weights couldn’t be saved. Try again.' };
  }
  changed();
  return { ok: true, message: 'Weights saved. They apply from the next request.' };
}

/** Removes a model's own weights; it goes back to the default ones. */
export async function deleteWeightsAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  await supabase.from('model_usage_weights').delete().eq('id', id.data).not('model_id', 'is', null);
  changed();
}

// ─────────────────────────── Credits ───────────────────────────

const adjustSchema = z.object({
  workspace_id: z.uuid(),
  direction: z.enum(['add', 'remove'], 'Choose add or remove.'),
  amount: z.coerce.number('Enter a number of credits.').int('Use a whole number of credits.').min(1, 'Enter at least 1 credit.').max(1_000_000_000, 'Use at most 1,000,000,000.'),
  expires_on: z
    .string()
    .transform((v) => (v === '' ? null : v))
    .refine((v) => v === null || (/^\d{4}-\d{2}-\d{2}$/.test(v) && Date.parse(`${v}T23:59:59Z`) > Date.now()), 'Choose a date after today, or leave it empty.'),
  note: z.string().trim().min(1, 'Say why, for the audit log.').max(300, 'Use 300 characters or fewer.'),
});

/** Adds credits to a workspace, or removes unspent ones. The database checks platform admin again and audits it. */
export async function adjustCreditsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = adjustSchema.safeParse({
    workspace_id: fd.get('workspace_id'),
    direction: fd.get('direction') ?? '',
    amount: fd.get('amount') ?? '',
    expires_on: fd.get('expires_on') ?? '',
    note: fd.get('note') ?? '',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const amount = v.direction === 'add' ? v.amount : -v.amount;
  const { error } = await supabase.rpc('adjust_credits', {
    p_workspace: v.workspace_id,
    p_amount: amount,
    p_expires_at: (v.direction === 'add' && v.expires_on ? new Date(`${v.expires_on}T23:59:59Z`).toISOString() : null) as string,
    p_note: v.note,
  });
  if (error) {
    // The database's own explanation for refused amounts (not enough unspent credits).
    if (error.code === '22023') return { errors: { amount: error.message } };
    return { message: 'The credits couldn’t be changed. Try again.' };
  }
  changed(v.workspace_id);
  return { ok: true, message: amount > 0 ? `${v.amount.toLocaleString('en-US')} credits added.` : `${v.amount.toLocaleString('en-US')} credits removed.` };
}
