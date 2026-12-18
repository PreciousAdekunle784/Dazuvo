'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth/session';
import { checkProvider, invalidateConnections, loadConnections, STRATEGIES, type HealthCheck } from '@/server/ai/provider';
import { normaliseProviderUrl, providerUrlProblem } from '@/server/ai/providerUrl';
import { fieldErrors, type ActionState } from '@/lib/validation';

/*
 * Model and provider governance. Every action re-checks platform admin on the
 * server, and the database checks it again (RLS on ai_models, ai_settings,
 * ai_providers and model_routes only lets platform admins write). Changes are
 * written to the audit log by triggers. Keys never pass through here: they
 * live in server environment variables, and a provider only names the variable.
 */

/** Provider IDs that exist (built in, registered or test), read fresh so a new one can be used at once. */
async function providerIds() {
  return new Set((await loadConnections({ fresh: true })).list().map((c) => c.id));
}

/** The submitted text fields, returned with errors so the form keeps what was typed. */
function typed(fd: FormData, keys: string[]): Record<string, string> {
  return Object.fromEntries(keys.map((k) => [k, String(fd.get(k) ?? '')]));
}
const ROUTE_FIELDS = ['model_id', 'provider', 'provider_model_id', 'priority'];

function changed() {
  invalidateConnections();
  revalidatePath('/admin/ai', 'layout');
  revalidatePath('/app', 'layout');
}

const optionalNumber = (max: number) =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= max), 'Enter a number, or leave it empty.');

const modelSchema = z.object({
  id: z.uuid().optional(),
  provider: z.string().regex(/^[a-z0-9_-]{2,40}$/, 'Choose a provider.'),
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
  version: z.string().trim().max(60, 'Use 60 characters or fewer.'),
  licence_name: z.string().trim().max(120, 'Use 120 characters or fewer.'),
  licence_url: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v === '' ? null : v))
    .refine((v) => v === null || /^https:\/\/\S+$/.test(v), 'Use an https:// link, or leave it empty.'),
  commercial_use: z.enum(['allowed', 'restricted', 'not_allowed', 'unknown']),
  routing_strategy: z
    .string()
    .transform((v) => (v === '' ? null : v))
    .refine((v) => v === null || (STRATEGIES as readonly string[]).includes(v), 'Choose a strategy.'),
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
    version: fd.get('version') ?? '',
    licence_name: fd.get('licence_name') ?? '',
    licence_url: fd.get('licence_url') ?? '',
    commercial_use: fd.get('commercial_use') || 'unknown',
    routing_strategy: fd.get('routing_strategy') ?? '',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { id, attachments, webSearch, slug, ...v } = parsed.data;
  const registry = await loadConnections({ fresh: true });
  const connection = registry.get(v.provider);
  if (!connection) return { errors: { provider: 'Choose a provider.' } };
  // Web research is only claimed for connections that can actually do it.
  // The public API ID: given, or derived from the display name.
  const derived = v.display_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
  const row = { ...v, slug: slug || (derived.length >= 2 ? derived : `model-${Date.now().toString(36)}`), capabilities: { attachments, webSearch: webSearch && !!connection?.supportsWebSearch } };
  const { error } = id ? await supabase.from('ai_models').update(row).eq('id', id) : await supabase.from('ai_models').insert(row);
  if (error) {
    if (error.code === '23505') {
      return error.message.includes('slug')
        ? { errors: { slug: 'Another model already uses this API model ID.' } }
        : { errors: { model_id: 'This model is already registered for that provider.' } };
    }
    return { message: 'The model couldn’t be saved. Try again.' };
  }
  changed();
  return { ok: true, message: id ? `${v.display_name} saved.` : `${v.display_name} added.` };
}

export async function setModelEnabledAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  await supabase.from('ai_models').update({ enabled: fd.get('enabled') === 'true' }).eq('id', id.data);
  changed();
}

export async function deleteModelAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  // Past replies keep their provider and model ID; only the registry entry goes.
  await supabase.from('ai_models').delete().eq('id', id.data);
  changed();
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
  routing_strategy: z.enum(STRATEGIES, 'Choose a strategy.'),
  deployment_failover: z.boolean(),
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
    routing_strategy: fd.get('routing_strategy') ?? '',
    deployment_failover: fd.get('deployment_failover') === 'on',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  if (!parsed.data.auto_enabled && !parsed.data.default_model) {
    return { errors: { default_model: 'With DAZUVO Auto off, choose the model new conversations start with.' } };
  }
  const { error } = await supabase.from('ai_settings').update({ ...parsed.data, updated_by: profile.id }).eq('id', true);
  if (error) return { message: 'Routing couldn’t be saved. Try again.' };
  changed();
  return { ok: true, message: 'Routing saved.' };
}

const voiceSchema = z.object({
  dictation_enabled: z.boolean(),
  voice_mode_enabled: z.boolean(),
  stt_provider: z.string().regex(/^[a-z0-9_-]{2,40}$/, 'Choose a provider.'),
  stt_model: z.string().trim().max(200),
  tts_provider: z.string().regex(/^[a-z0-9_-]{2,40}$/, 'Choose a provider.'),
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
  const ids = await providerIds();
  if (!ids.has(v.stt_provider)) return { errors: { stt_provider: 'Choose a provider.' } };
  if (!ids.has(v.tts_provider)) return { errors: { tts_provider: 'Choose a provider.' } };
  if (v.dictation_enabled && !v.stt_model) return { errors: { stt_model: 'Enter the speech-to-text model, or switch dictation off.' } };
  if (v.voice_mode_enabled && (!v.tts_model || !v.tts_voices.length)) {
    return { errors: { tts_model: 'Voice mode needs a text-to-speech model and at least one voice.' } };
  }
  if (v.voice_mode_enabled && !v.dictation_enabled) return { errors: { voice_mode_enabled: 'Voice mode needs dictation (speech-to-text) switched on.' } };
  const { error } = await supabase.from('ai_settings').update({ ...v, updated_by: profile.id }).eq('id', true);
  if (error) return { message: 'Voice settings couldn’t be saved. Try again.' };
  changed();
  return { ok: true, message: 'Voice settings saved.' };
}

export type ConnectionCheck = HealthCheck;

/** Asks a provider which models it serves: a live check of its address and key, without showing either. Records its health. */
export async function checkConnectionAction(provider: string): Promise<ConnectionCheck> {
  await requireAdmin();
  const connection = (await loadConnections({ fresh: true })).get(provider);
  if (!connection) return { ok: false, message: 'There’s no such provider.' };
  const result = await checkProvider(connection);
  changed();
  return result;
}

// ─────────────────────────── Providers ───────────────────────────

const providerSchema = z.object({
  isNew: z.boolean(),
  id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{2,40}$/, 'Use 2–40 lowercase letters, numbers, dashes or underscores.')
    .refine((v) => v !== 'test' && v !== 'dazuvo', 'That ID is reserved.'),
  label: z.string().trim().min(1, 'Name the provider.').max(60, 'Use 60 characters or fewer.'),
  kind: z.enum(['self_hosted', 'external'], 'Choose where it runs.'),
  base_url: z.string().trim().min(1, 'Enter the provider’s API address.').max(500),
  secret_env: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .refine((v) => v === null || /^DAZUVO_PROVIDER_KEY_[A-Z0-9_]{1,60}$/.test(v), 'Use a variable name starting DAZUVO_PROVIDER_KEY_, in capitals.'),
  timeout_s: z.coerce.number().int('Use a whole number of seconds.').min(1, 'Use at least 1 second.').max(600, 'Use 600 seconds or fewer.'),
  data_handling: z.string().trim().max(500, 'Use 500 characters or fewer.'),
  enabled: z.boolean(),
  authorised: z.boolean(),
});

/** Registers or edits a provider. Built-in providers can only be switched on or off. */
export async function saveProviderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireAdmin();
  if (fd.get('builtin') === 'true') {
    const enabled = fd.get('enabled') === 'on';
    const { error } = await supabase.from('ai_providers').update({ enabled, updated_by: profile.id }).eq('id', String(fd.get('id'))).eq('builtin', true);
    if (error) return { message: 'The provider couldn’t be saved. Try again.' };
    changed();
    return { ok: true, message: 'Provider saved.' };
  }
  const parsed = providerSchema.safeParse({
    isNew: fd.get('isNew') === 'true',
    id: fd.get('id') ?? '',
    label: fd.get('label') ?? '',
    kind: fd.get('kind') ?? '',
    base_url: fd.get('base_url') ?? '',
    secret_env: fd.get('secret_env') ?? '',
    timeout_s: fd.get('timeout_s') || 60,
    data_handling: fd.get('data_handling') ?? '',
    enabled: fd.get('enabled') === 'on',
    authorised: fd.get('authorised') === 'on',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { isNew, timeout_s, ...v } = parsed.data;
  const base_url = normaliseProviderUrl(v.base_url);
  const urlProblem = providerUrlProblem(base_url);
  if (urlProblem) return { errors: { base_url: urlProblem } };
  if (v.kind === 'external' && v.enabled && v.authorised && !v.data_handling) {
    return { errors: { data_handling: 'Before approving an external provider, note how it handles the data DAZUVO sends.' } };
  }
  const row = { ...v, base_url, timeout_ms: timeout_s * 1000, authorised: v.kind === 'external' ? v.authorised : true, updated_by: profile.id };
  const { error } = isNew ? await supabase.from('ai_providers').insert(row) : await supabase.from('ai_providers').update(row).eq('id', v.id).eq('builtin', false);
  if (error) {
    if (error.code === '23505') return { errors: { id: 'Another provider already uses this ID.' } };
    return { message: 'The provider couldn’t be saved. Try again.' };
  }
  changed();
  return { ok: true, message: isNew ? `${v.label} added.` : `${v.label} saved.` };
}

export async function deleteProviderAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.string().regex(/^[a-z0-9_-]{2,40}$/).safeParse(fd.get('id'));
  if (!id.success) return;
  // A provider that is a model's primary deployment stays until that model moves.
  const { count } = await supabase.from('ai_models').select('id', { count: 'exact', head: true }).eq('provider', id.data);
  if (count) return;
  await supabase.from('ai_providers').delete().eq('id', id.data).eq('builtin', false);
  changed();
}

// ─────────────────────────── Deployments ───────────────────────────

const routeSchema = z.object({
  model_id: z.uuid('Choose a model.'),
  provider: z.string().regex(/^[a-z0-9_-]{2,40}$/, 'Choose a provider.'),
  provider_model_id: z.string().trim().min(1, 'Enter the model’s ID on that provider.').max(200),
  priority: z.coerce.number().int('Use a whole number.').min(0, 'Use 0 or more.').max(1000, 'Use 1,000 or less.'),
});

/** Adds a deployment: the same model, served by another provider. */
export async function addRouteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = routeSchema.safeParse({
    model_id: fd.get('model_id') ?? '',
    provider: fd.get('provider') ?? '',
    provider_model_id: fd.get('provider_model_id') ?? '',
    priority: fd.get('priority') || 10,
  });
  const values = typed(fd, ROUTE_FIELDS);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  const v = parsed.data;
  const ids = await providerIds();
  if (!ids.has(v.provider) || v.provider === 'test') return { errors: { provider: 'Choose a registered provider.' }, values };
  const { data: model } = await supabase.from('ai_models').select('provider, model_id').eq('id', v.model_id).maybeSingle();
  if (!model) return { errors: { model_id: 'Choose a model.' }, values };
  if (model.provider === v.provider && model.model_id === v.provider_model_id) return { errors: { provider_model_id: 'That’s already this model’s primary deployment.' }, values };
  const { error } = await supabase.from('model_routes').insert(v);
  if (error) {
    if (error.code === '23505') return { errors: { provider_model_id: 'This deployment already exists.' }, values };
    return { message: 'The deployment couldn’t be added. Try again.', values };
  }
  changed();
  return { ok: true, message: 'Deployment added.' };
}

export async function setRouteEnabledAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  await supabase.from('model_routes').update({ enabled: fd.get('enabled') === 'true' }).eq('id', id.data);
  changed();
}

export async function deleteRouteAction(fd: FormData) {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  await supabase.from('model_routes').delete().eq('id', id.data);
  changed();
}
