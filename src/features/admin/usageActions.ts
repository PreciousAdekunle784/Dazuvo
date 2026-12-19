'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth/session';
import { fieldErrors, type ActionState } from '@/lib/validation';

/*
 * Prices and workspace limits. Each action re-checks platform admin on the
 * server, and RLS checks it again (only platform admins write ai_prices and
 * workspace_quotas). Triggers write every change to the audit log.
 */

const price = (max: number) =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= max), `Enter an amount from 0 to ${max.toLocaleString('en-US')}, or leave it empty.`);

const UNITS = ['input_per_mtok', 'output_per_mtok', 'per_image', 'per_audio_minute', 'per_mchars', 'per_video_second'] as const;

const priceSchema = z.object({
  provider_id: z.string().regex(/^[a-z0-9_-]{2,40}$/, 'Choose a provider.'),
  provider_model_id: z.string().trim().min(1).max(200),
  input_per_mtok: price(100_000),
  output_per_mtok: price(100_000),
  per_image: price(10_000),
  per_audio_minute: price(10_000),
  per_mchars: price(100_000),
  per_video_second: price(10_000),
  source_url: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v === '' ? null : v))
    .refine((v) => v === null || /^https:\/\/\S+$/.test(v), 'Use an https:// link to where the price is published, or leave it empty.'),
  notes: z.string().trim().max(300, 'Use 300 characters or fewer.'),
});

export async function savePriceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireAdmin();
  const parsed = priceSchema.safeParse({
    provider_id: fd.get('provider_id') ?? '',
    provider_model_id: fd.get('provider_model_id') ?? '',
    ...Object.fromEntries(UNITS.map((u) => [u, fd.get(u) ?? ''])),
    source_url: fd.get('source_url') ?? '',
    notes: fd.get('notes') ?? '',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  if (UNITS.every((u) => v[u] === null)) return { errors: { [UNITS[0]]: 'Enter at least one price, or use “Remove price”.' } };
  const { error } = await supabase.from('ai_prices').upsert({ ...v, updated_by: profile.id }, { onConflict: 'provider_id,provider_model_id' });
  if (error) {
    if (error.message.includes('price_requires_external_provider')) return { message: 'Prices are for external providers. DAZUVO’s own servers are costed from their hourly rate.' };
    return { message: 'The price couldn’t be saved. Try again.' };
  }
  revalidatePath('/admin/ai', 'layout');
  return { ok: true, message: 'Price saved. New requests are costed with it; earlier ones keep the price they had.' };
}

export async function deletePriceAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  await supabase.from('ai_prices').delete().eq('id', id.data);
  revalidatePath('/admin/ai', 'layout');
}

const quotaSchema = z
  .object({
    workspace_id: z.uuid(),
    monthly_requests: z
      .string()
      .trim()
      .transform((v) => (v === '' ? null : Number(v)))
      .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 100_000_000), 'Use a whole number from 1 to 100,000,000, or leave it empty.'),
    monthly_cost_usd: z
      .string()
      .trim()
      .transform((v) => (v === '' ? null : Number(v)))
      .refine((v) => v === null || (Number.isFinite(v) && v >= 0.01 && v <= 1_000_000), 'Use an amount from 0.01 to 1,000,000, or leave it empty.'),
    notes: z.string().trim().max(300, 'Use 300 characters or fewer.'),
  })
  .refine((v) => v.monthly_requests !== null || v.monthly_cost_usd !== null, { path: ['monthly_requests'], message: 'Set a limit, or use “Remove limits”.' });

export async function saveWorkspaceQuotaAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireAdmin();
  const parsed = quotaSchema.safeParse({
    workspace_id: fd.get('workspace_id'),
    monthly_requests: fd.get('monthly_requests') ?? '',
    monthly_cost_usd: fd.get('monthly_cost_usd') ?? '',
    notes: fd.get('notes') ?? '',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { error } = await supabase.from('workspace_quotas').upsert({ ...parsed.data, updated_by: profile.id }, { onConflict: 'workspace_id' });
  if (error) return { message: 'The limits couldn’t be saved. Try again.' };
  revalidatePath(`/admin/workspaces/${parsed.data.workspace_id}`);
  return { ok: true, message: 'Limits saved. They apply from the next request.' };
}

export async function removeWorkspaceQuotaAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('workspace_id'));
  if (!id.success) return;
  await supabase.from('workspace_quotas').delete().eq('workspace_id', id.data);
  revalidatePath(`/admin/workspaces/${id.data}`);
}
