'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth/session';
import { checkProvider, invalidateConnections, loadConnections, STRATEGIES, type HealthCheck } from '@/server/ai/provider';
import { normaliseProviderUrl, providerUrlProblem } from '@/server/ai/providerUrl';
import { runpodUrlProblem } from '@/server/ai/adapters/runpodRules';
import { parseSize } from '@/server/ai/imageFormat';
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
  modality: z.enum(['text', 'image', 'transcription', 'speech', 'video'], 'Choose what the model does.'),
  category: z.enum(['fast', 'reasoning', 'creative'], 'Choose a category.'),
  attachments: z.boolean(),
  webSearch: z.boolean(),
  generate: z.boolean(),
  edit: z.boolean(),
  fromImage: z.boolean(),
  watchesVideo: z.boolean(),
  durations: z
    .string()
    .max(100)
    .transform((v) => [...new Set(v.split(/[\s,]+/).filter(Boolean))])
    .refine((list) => list.length <= 8, 'List up to 8 lengths.')
    .refine((list) => list.every((x) => /^\d{1,3}$/.test(x) && Number(x) >= 1 && Number(x) <= 120), 'Use whole seconds from 1 to 120, separated by commas.')
    .transform((list) => list.map(Number)),
  sizes: z
    .string()
    .max(200)
    .transform((v) => [...new Set(v.toLowerCase().split(/[\s,]+/).filter(Boolean))])
    .refine((list) => list.length <= 8, 'List up to 8 sizes.')
    .refine((list) => list.every((x) => parseSize(x) !== null), 'Write sizes as WIDTHxHEIGHT, such as 1024x1024 (64–4096 pixels a side).'),
  max_images: z.coerce.number().int('Use a whole number.').min(1, 'Use 1 to 4.').max(4, 'Use 1 to 4.'),
  voices: z
    .string()
    .max(2000)
    .transform((v) => [...new Set(v.split(/[,\n]/).map((w) => w.trim()).filter(Boolean))])
    .refine((list) => list.length <= 20, 'List up to 20 voices.')
    .refine((list) => list.every((w) => /^[A-Za-z0-9_.-]{1,60}$/.test(w)), 'Use the provider’s voice IDs: letters, numbers, dots, dashes or underscores.'),
  context_window: optionalNumber(10_000_000).refine((v) => v === null || Number.isInteger(v), 'Use a whole number.'),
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
    modality: fd.get('modality') || 'text',
    category: fd.get('category') || 'creative',
    attachments: fd.get('attachments') === 'on',
    webSearch: fd.get('webSearch') === 'on',
    generate: fd.get('generate') === 'on',
    edit: fd.get('edit') === 'on',
    fromImage: fd.get('fromImage') === 'on',
    watchesVideo: fd.get('watchesVideo') === 'on',
    durations: fd.get('durations') ?? '',
    sizes: fd.get('sizes') ?? '',
    max_images: fd.get('max_images') || 1,
    voices: fd.get('voices') ?? '',
    context_window: fd.get('context_window') ?? '',
    enabled: fd.get('enabled') === 'on',
    sort: fd.get('sort') || 0,
    version: fd.get('version') ?? '',
    licence_name: fd.get('licence_name') ?? '',
    licence_url: fd.get('licence_url') ?? '',
    commercial_use: fd.get('commercial_use') || 'unknown',
    routing_strategy: fd.get('routing_strategy') ?? '',
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { id, attachments, webSearch, generate, edit, sizes, max_images, voices, durations, fromImage, watchesVideo, slug, modality: kind, ...v } = parsed.data;
  const registry = await loadConnections({ fresh: true });
  const connection = registry.get(v.provider);
  if (!connection) return { errors: { provider: 'Choose a provider.' } };
  const image = kind === 'image';
  const video = kind === 'video';
  const audio = kind === 'transcription' || kind === 'speech';
  const needs = { text: 'chat', image: 'images', transcription: 'stt', speech: 'tts', video: 'video' } as const;
  if (!connection.offers.includes(needs[kind])) {
    const what = { text: 'chat', image: 'image', transcription: 'speech-to-text', speech: 'text-to-speech', video: 'video' }[kind];
    return { errors: { provider: `This provider can’t serve ${what} models.${image || video ? ' vLLM serves language models only.' : ''}` } };
  }
  if (image && !generate && !edit) return { errors: { generate: 'Tick what the model can do: make images, edit them, or both.' } };
  if (kind === 'speech' && !voices.length) return { errors: { voices: 'List at least one voice, exactly as the model server names it.' } };
  // Web research is only claimed for connections that can actually do it.
  // The public API ID: given, or derived from the display name.
  const derived = v.display_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
  const capabilities = image
    ? { generate, edit, sizes, maxImages: max_images }
    : video
      ? { task: 'generation', durations, sizes, fromImage }
      : audio
        ? { task: kind, ...(kind === 'speech' && { voices }) }
        : { attachments, webSearch: webSearch && !!connection?.supportsWebSearch, video: watchesVideo };
  // Image, video and audio models have no chat category or context window: Auto never routes chat to them.
  const row = {
    ...v,
    modality: audio ? ('audio' as const) : kind,
    ...((image || audio || video) && { category: 'creative' as const, context_window: null }),
    slug: slug || (derived.length >= 2 ? derived : `model-${Date.now().toString(36)}`),
    capabilities,
  };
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
  // Conversations and Auto use chat models only.
  const chosen = (['default_model', 'route_fast', 'route_reasoning', 'route_creative'] as const).filter((k) => parsed.data[k]);
  if (chosen.length) {
    const { data: picked } = await supabase.from('ai_models').select('id, modality').in('id', chosen.map((k) => parsed.data[k]!));
    const notText = new Set((picked ?? []).filter((m) => m.modality !== 'text').map((m) => m.id));
    const wrong = chosen.filter((k) => notText.has(parsed.data[k]!));
    if (wrong.length) return { errors: Object.fromEntries(wrong.map((k) => [k, 'Choose a chat model. Image models can’t answer conversations.'])) };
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

/** A check's result, with the model IDs registered on this provider that it says it doesn't serve (a retired model, or a typo). */
export type ConnectionCheck = HealthCheck & { missing?: string[] };

/** A provider may list a model as “models/<id>” (Google does) while requests name it “<id>”. */
const bareModelId = (id: string) => id.replace(/^models\//, '');

/** Asks a provider which models it serves: a live check of its address and key, without showing either. Records its health. */
export async function checkConnectionAction(provider: string): Promise<ConnectionCheck> {
  const { supabase } = await requireAdmin();
  const connection = (await loadConnections({ fresh: true })).get(provider);
  if (!connection) return { ok: false, message: 'There’s no such provider.' };
  const result = await checkProvider(connection);
  changed();
  if (!result.ok || !result.models?.length) return result;
  // Requests for a model the provider doesn't serve fail (“doesn’t offer this model”), so those are named here.
  const [models, routes] = await Promise.all([
    supabase.from('ai_models').select('model_id').eq('provider', provider).eq('enabled', true),
    supabase.from('model_routes').select('provider_model_id').eq('provider', provider).eq('enabled', true),
  ]);
  const served = new Set(result.models.map(bareModelId));
  const registered = [...(models.data ?? []).map((m) => m.model_id), ...(routes.data ?? []).map((r) => r.provider_model_id)];
  const missing = [...new Set(registered)].filter((id) => !served.has(bareModelId(id)));
  return missing.length ? { ...result, missing } : result;
}

// ─────────────────────────── Providers ───────────────────────────

const optionalInt = (min: number, max: number, message: string) =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v >= min && v <= max), message);

const seconds = (max: number) => z.coerce.number().int('Use a whole number of seconds.').min(1, 'Use at least 1 second.').max(max, `Use ${max} seconds or fewer.`);

/** Server software and time limits, for every provider DAZUVO runs or calls. */
const timingSchema = z
  .object({
    adapter: z.enum(['openai_compatible', 'vllm', 'runpod_serverless'], 'Choose the server software.'),
    timeout_s: seconds(600),
    start_timeout_s: seconds(300),
  })
  .refine((v) => v.start_timeout_s <= v.timeout_s, { path: ['start_timeout_s'], message: 'Use no more than the request time limit.' });

/** What an administrator knows about the machine behind a self-hosted provider. */
const serverSchema = z.object({
  hosting: z.string().trim().max(80, 'Use 80 characters or fewer.'),
  gpu_type: z.string().trim().max(80, 'Use 80 characters or fewer.'),
  gpu_count: optionalInt(1, 64, 'Use 1 to 64, or leave it empty.'),
  region: z.string().trim().max(80, 'Use 80 characters or fewer.'),
  max_concurrency: optionalInt(1, 10_000, 'Use 1 to 10,000, or leave it empty for no limit.'),
  hourly_cost_usd: optionalNumber(100_000),
  notes: z.string().trim().max(500, 'Use 500 characters or fewer.'),
});
type ServerFields = z.infer<typeof serverSchema>;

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
  data_handling: z.string().trim().max(500, 'Use 500 characters or fewer.'),
  enabled: z.boolean(),
  authorised: z.boolean(),
});

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');

function parseTiming(fd: FormData) {
  return timingSchema.safeParse({ adapter: fd.get('adapter') || 'openai_compatible', timeout_s: fd.get('timeout_s') || 60, start_timeout_s: fd.get('start_timeout_s') || 20 });
}
function parseServer(fd: FormData) {
  return serverSchema.safeParse(Object.fromEntries(['hosting', 'gpu_type', 'gpu_count', 'region', 'max_concurrency', 'hourly_cost_usd', 'notes'].map((k) => [k, str(fd, k)])));
}

/** Keeps the machine details of a self-hosted provider; nothing entered removes them. */
async function saveServer(supabase: Awaited<ReturnType<typeof requireAdmin>>['supabase'], providerId: string, v: ServerFields, userId: string) {
  const empty = !v.hosting && !v.gpu_type && v.gpu_count === null && !v.region && v.max_concurrency === null && v.hourly_cost_usd === null && !v.notes;
  if (empty) return supabase.from('inference_servers').delete().eq('provider_id', providerId);
  return supabase.from('inference_servers').upsert({ provider_id: providerId, ...v, updated_by: userId }, { onConflict: 'provider_id' });
}

/**
 * Registers or edits a provider. A built-in provider keeps its identity (its
 * address and key are environment variables); its software, time limits,
 * machine details and on/off switch can change.
 */
export async function saveProviderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireAdmin();
  const timing = parseTiming(fd);
  const builtin = fd.get('builtin') === 'true';
  const selfHosted = builtin || fd.get('kind') === 'self_hosted';
  const server = selfHosted ? parseServer(fd) : null;
  const sub = { ...(timing.success ? {} : fieldErrors(timing.error)), ...(server && !server.success ? fieldErrors(server.error) : {}) };

  if (builtin) {
    if (!timing.success || (server && !server.success)) return { errors: sub };
    if (timing.data.adapter === 'runpod_serverless') return { errors: { adapter: 'DAZUVO’s built-in server can’t be a RunPod Serverless endpoint. Register the endpoint as its own provider.' } };
    const id = 'dazuvo';
    const t = timing.data;
    const { error } = await supabase
      .from('ai_providers')
      .update({ enabled: fd.get('enabled') === 'on', adapter: t.adapter, timeout_ms: t.timeout_s * 1000, start_timeout_ms: t.start_timeout_s * 1000, updated_by: profile.id })
      .eq('id', id)
      .eq('builtin', true);
    if (error) return { message: 'The provider couldn’t be saved. Try again.' };
    const { error: e2 } = await saveServer(supabase, id, server!.data!, profile.id);
    if (e2) return { message: 'The server details couldn’t be saved. Try again.' };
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
    data_handling: fd.get('data_handling') ?? '',
    enabled: fd.get('enabled') === 'on',
    authorised: fd.get('authorised') === 'on',
  });
  if (!parsed.success || !timing.success || (server && !server.success)) return { errors: { ...(parsed.success ? {} : fieldErrors(parsed.error)), ...sub } };
  const { isNew, ...v } = parsed.data;
  const t = timing.data;
  const base_url = normaliseProviderUrl(v.base_url);
  const urlProblem = providerUrlProblem(base_url);
  if (urlProblem) return { errors: { base_url: urlProblem } };
  if (v.kind === 'external' && v.enabled && v.authorised && !v.data_handling) {
    return { errors: { data_handling: 'Before approving an external provider, note how it handles the data DAZUVO sends.' } };
  }
  if (v.kind === 'external' && t.adapter === 'vllm') return { errors: { adapter: 'vLLM is for DAZUVO’s own servers. Choose OpenAI-compatible for an external provider.' } };
  if (v.kind === 'external' && t.adapter === 'runpod_serverless') return { errors: { adapter: 'A RunPod endpoint runs DAZUVO’s own models. Choose “DAZUVO’s own server” for it.' } };
  if (t.adapter === 'runpod_serverless') {
    const problem = runpodUrlProblem(base_url);
    if (problem) return { errors: { base_url: problem } };
  }
  const row = {
    ...v,
    base_url,
    adapter: t.adapter,
    timeout_ms: t.timeout_s * 1000,
    start_timeout_ms: t.start_timeout_s * 1000,
    authorised: v.kind === 'external' ? v.authorised : true,
    updated_by: profile.id,
  };
  // An external provider has no machine details: remove them before the provider changes kind.
  if (!isNew && v.kind === 'external') await supabase.from('inference_servers').delete().eq('provider_id', v.id);
  const { error } = isNew ? await supabase.from('ai_providers').insert(row) : await supabase.from('ai_providers').update(row).eq('id', v.id).eq('builtin', false);
  if (error) {
    if (error.code === '23505') return { errors: { id: 'Another provider already uses this ID.' } };
    return { message: 'The provider couldn’t be saved. Try again.' };
  }
  if (server?.success) {
    const { error: e2 } = await saveServer(supabase, v.id, server.data, profile.id);
    if (e2) {
      changed();
      return { message: `${v.label} was saved, but its server details weren’t. Try saving again.` };
    }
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
