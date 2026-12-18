'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth/session';
import { AiProviderError, CONNECTION_IDS, getConnection } from '@/server/ai/provider';
import { fieldErrors, type ActionState } from '@/lib/validation';

/*
 * Model governance. Every action re-checks platform admin on the server, and
 * the database checks it again (RLS on ai_models and ai_settings only lets
 * platform admins write). Changes are written to the audit log by a trigger.
 * Keys and endpoints never pass through here: they live in server environment
 * variables, and models only name which configured connection they use.
 */

const optionalNumber = (max: number) =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= max), 'Enter a number, or leave it empty.');

const modelSchema = z.object({
  id: z.uuid().optional(),
  provider: z.string().refine((v) => CONNECTION_IDS.includes(v), 'Choose a connection.'),
  model_id: z.string().trim().min(1, 'Enter the model’s ID on the provider.').max(200),
  display_name: z.string().trim().min(1, 'Enter a name people will see.').max(60, 'Use 60 characters or fewer.'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(63)
    .refine((v) => v === '' || (/^[a-z0-9][a-z0-9.-]{1,62}$/.test(v) && v !== 'dazuvo-auto'), 'Use lowercase letters, numbers, dots and dashes (2–63 characters).'),
  description: z.string().trim().max(300, 'Use 300 characters or fewer.'),
  intended_use: z.string().trim().max(200, 'Use 200 characters or fewer.'),
  category: z.enum(['fast', 'reasoning', 'creative'], 'Choose a category.'),
  attachments: z.boolean(),
  webSearch: z.boolean(),
  context_window: optionalNumber(10_000_000).refine((v) => v === null || Number.isInteger(v), 'Use a whole number.'),
  input_cost_per_mtok: optionalNumber(100_000),
  output_cost_per_mtok: optionalNumber(100_000),
  enabled: z.boolean(),
  sort: z.coerce.number().int().min(0).max(10_000),
});

export async function saveModelAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = modelSchema.safeParse({
    id: fd.get('id') || undefined,
    provider: fd.get('provider') ?? '',
    model_id: fd.get('model_id') ?? '',
    display_name: fd.get('display_name') ?? '',
    slug: fd.get('slug') ?? '',
    description: fd.get('description') ?? '',
    intended_use: fd.get('intended_use') ?? '',
    category: fd.get('category') ?? '',
    attachments: fd.get('attachments') === 'on',
    webSearch: fd.get('webSearch') === 'on',
    context_window: fd.get('context_window') ?? '',
    input_cost_per_mtok: fd.get('input_cost_per_mtok') ?? '',
    output_cost_per_mtok: fd.get('output_cost_per_mtok') ?? '',
    enabled: fd.get('enabled') === 'on',
    sort: fd.get('sort') || 0,
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { id, attachments, webSearch, slug, ...v } = parsed.data;
  // Web research is only claimed for connections that can actually do it.
  const connection = getConnection(v.provider);
  // The public API ID: given, or derived from the display name.
  const derived = v.display_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
  const row = { ...v, slug: slug || (derived.length >= 2 ? derived : `model-${Date.now().toString(36)}`), capabilities: { attachments, webSearch: webSearch && !!connection?.supportsWebSearch } };
  const { error } = id ? await supabase.from('ai_models').update(row).eq('id', id) : await supabase.from('ai_models').insert(row);
  if (error) {
    if (error.code === '23505') {
      return error.message.includes('slug')
        ? { errors: { slug: 'Another model already uses this API model ID.' } }
        : { errors: { model_id: 'This model is already registered for that connection.' } };
    }
    return { message: 'The model couldn’t be saved. Try again.' };
  }
  revalidatePath('/admin/ai');
  revalidatePath('/app', 'layout');
  return { ok: true, message: id ? `${v.display_name} saved.` : `${v.display_name} added.` };
}

export async function setModelEnabledAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  await supabase.from('ai_models').update({ enabled: fd.get('enabled') === 'true' }).eq('id', id.data);
  revalidatePath('/admin/ai');
  revalidatePath('/app', 'layout');
}

export async function deleteModelAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  // Past replies keep their provider and model ID; only the registry entry goes.
  await supabase.from('ai_models').delete().eq('id', id.data);
  revalidatePath('/admin/ai');
  revalidatePath('/app', 'layout');
}

const keywords = z
  .string()
  .max(4000)
  .transform((v) =>
    [...new Set(v.split(/[,\n]/).map((w) => w.trim().toLowerCase()).filter(Boolean))].slice(0, 100),
  )
  .refine((list) => list.every((w) => w.length <= 40), 'Keep each keyword to 40 characters.');
const modelRef = z
  .string()
  .transform((v) => (v === '' ? null : v))
  .refine((v) => v === null || z.uuid().safeParse(v).success, 'Choose a model.');

const routingSchema = z.object({
  auto_enabled: z.boolean(),
  default_model: modelRef,
  route_fast: modelRef,
  route_reasoning: modelRef,
  route_creative: modelRef,
  reasoning_keywords: keywords,
  creative_keywords: keywords,
  long_prompt_chars: z.coerce.number().int('Use a whole number.').min(50, 'Use at least 50.').max(20_000, 'Use 20,000 or fewer.'),
});

export async function saveRoutingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireAdmin();
  const parsed = routingSchema.safeParse({
    auto_enabled: fd.get('auto_enabled') === 'on',
    default_model: fd.get('default_model') ?? '',
    route_fast: fd.get('route_fast') ?? '',
    route_reasoning: fd.get('route_reasoning') ?? '',
    route_creative: fd.get('route_creative') ?? '',
    reasoning_keywords: fd.get('reasoning_keywords') ?? '',
    creative_keywords: fd.get('creative_keywords') ?? '',
    long_prompt_chars: fd.get('long_prompt_chars') ?? '',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  if (!parsed.data.auto_enabled && !parsed.data.default_model) {
    return { errors: { default_model: 'With DAZUVO Auto off, choose the model new conversations start with.' } };
  }
  const { error } = await supabase.from('ai_settings').update({ ...parsed.data, updated_by: profile.id }).eq('id', true);
  if (error) return { message: 'Routing couldn’t be saved. Try again.' };
  revalidatePath('/admin/ai');
  revalidatePath('/app', 'layout');
  return { ok: true, message: 'Routing saved.' };
}

const voiceSchema = z.object({
  dictation_enabled: z.boolean(),
  voice_mode_enabled: z.boolean(),
  stt_provider: z.string().refine((v) => CONNECTION_IDS.includes(v), 'Choose a connection.'),
  stt_model: z.string().trim().max(200),
  tts_provider: z.string().refine((v) => CONNECTION_IDS.includes(v), 'Choose a connection.'),
  tts_model: z.string().trim().max(200),
  tts_voices: z
    .string()
    .max(2000)
    .transform((v) => [...new Set(v.split(/[,\n]/).map((w) => w.trim()).filter(Boolean))])
    .refine((list) => list.length <= 20, 'List up to 20 voices.')
    .refine((list) => list.every((w) => /^[A-Za-z0-9_.-]{1,60}$/.test(w)), 'Use the provider’s voice IDs: letters, numbers, dots, dashes or underscores.'),
});

export async function saveVoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireAdmin();
  const parsed = voiceSchema.safeParse({
    dictation_enabled: fd.get('dictation_enabled') === 'on',
    voice_mode_enabled: fd.get('voice_mode_enabled') === 'on',
    stt_provider: fd.get('stt_provider') ?? '',
    stt_model: fd.get('stt_model') ?? '',
    tts_provider: fd.get('tts_provider') ?? '',
    tts_model: fd.get('tts_model') ?? '',
    tts_voices: fd.get('tts_voices') ?? '',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  if (v.dictation_enabled && !v.stt_model) return { errors: { stt_model: 'Enter the speech-to-text model, or switch dictation off.' } };
  if (v.voice_mode_enabled && (!v.tts_model || !v.tts_voices.length)) {
    return { errors: { tts_model: 'Voice mode needs a text-to-speech model and at least one voice.' } };
  }
  if (v.voice_mode_enabled && !v.dictation_enabled) return { errors: { voice_mode_enabled: 'Voice mode needs dictation (speech-to-text) switched on.' } };
  const { error } = await supabase.from('ai_settings').update({ ...v, updated_by: profile.id }).eq('id', true);
  if (error) return { message: 'Voice settings couldn’t be saved. Try again.' };
  revalidatePath('/admin/ai');
  revalidatePath('/app', 'layout');
  return { ok: true, message: 'Voice settings saved.' };
}

export type ConnectionCheck = { ok: true; models: string[] } | { ok: false; message: string };

/** Asks a connection which models it serves: a live check of the URL and key, without showing either. */
export async function checkConnectionAction(provider: string): Promise<ConnectionCheck> {
  await requireAdmin();
  const connection = CONNECTION_IDS.includes(provider) ? getConnection(provider) : null;
  if (!connection?.configured) return { ok: false, message: 'This connection isn’t configured on the server.' };
  if (!connection.listModels) return { ok: false, message: 'This connection can’t list its models.' };
  try {
    return { ok: true, models: (await connection.listModels(AbortSignal.timeout(15_000))).slice(0, 100) };
  } catch (e) {
    return { ok: false, message: e instanceof AiProviderError ? e.message : 'The connection check failed.' };
  }
}
