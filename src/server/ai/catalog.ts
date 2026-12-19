import 'server-only';
import { releaseCredits, settleCredits, usedAnything } from '@/server/billing/credits';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables } from '@/lib/database.types';
import { AUTO, NOT_CONNECTED, selectionAvailable, type AiCatalog, type ModelCapabilities, type ModelCategory, type ModelOption } from '@/lib/ai';
import { createAdminClient } from '@/server/supabase/admin';
import { loadEntitlements, lockedModelMessage } from '@/server/billing/entitlements';
import type { Profile } from '@/server/auth/session';
import { randomUUID } from 'node:crypto';
import { loadConnections, type Registry } from './connections';
import { costOf, MODALITY } from './usage';
import { asStrategy, deploymentsFor, type Deployment, type RouteRow, type Strategy } from './routing';
import type { AiConnection } from './types';

type Client = SupabaseClient<Database>;
export type ModelRow = Tables<'ai_models'>;
export type AiSettings = Tables<'ai_settings'>;

const MODEL_COLUMNS =
  'id, provider, model_id, slug, display_name, description, intended_use, category, capabilities, context_window, enabled, sort, created_at, updated_at, modality, version, licence_name, licence_url, commercial_use, routing_strategy';

/** Platform AI settings, read with the service role (people can't read them directly). */
export async function loadAiSettings(): Promise<AiSettings | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  const { data } = await admin.from('ai_settings').select('*').eq('id', true).maybeSingle();
  return data;
}

/** What a model can do on the deployments that can serve it now. Web research needs a provider that offers it. */
export function capabilitiesOf(row: Pick<ModelRow, 'capabilities'>, deployments: Deployment[]): ModelCapabilities {
  const c = (row.capabilities ?? {}) as Record<string, unknown>;
  return { attachments: c.attachments === true, webSearch: c.webSearch === true && deployments.some((d) => d.connection.supportsWebSearch) };
}

/** Providers, platform settings and model deployments: what routing needs. Read with the service role. */
export type RoutingContext = { registry: Registry; settings: AiSettings | null; routes: RouteRow[]; strategy: Strategy; failover: boolean };

export async function loadRoutingContext(): Promise<RoutingContext> {
  const admin = createAdminClient();
  const [registry, settings, routes] = await Promise.all([
    loadConnections(),
    loadAiSettings(),
    admin
      ? admin
          .from('model_routes')
          .select('id, model_id, provider, provider_model_id, priority, enabled')
          .eq('enabled', true)
          .then(({ data }) => (data ?? []) as RouteRow[])
      : Promise.resolve([] as RouteRow[]),
  ]);
  return { registry, settings, routes, strategy: asStrategy(settings?.routing_strategy) ?? 'self_hosted_first', failover: settings?.deployment_failover ?? true };
}

/** A model's usable deployments, in the order the routing strategy tries them. Text, image and audio models; video comes later. */
export function deploymentsOf(row: ModelRow, ctx: RoutingContext): Deployment[] {
  if (row.modality === 'text') return deploymentsFor(row, ctx.routes, ctx.registry, ctx.strategy, 'chat');
  if (row.modality === 'image') return deploymentsFor(row, ctx.routes, ctx.registry, ctx.strategy, 'images');
  if (row.modality === 'video') return videoCapabilitiesOf(row).task ? deploymentsFor(row, ctx.routes, ctx.registry, ctx.strategy, 'video') : [];
  if (row.modality === 'audio') {
    const task = audioCapabilitiesOf(row).task;
    return task ? deploymentsFor(row, ctx.routes, ctx.registry, ctx.strategy, task === 'transcription' ? 'stt' : 'tts') : [];
  }
  return [];
}

/** What an audio model does, as an administrator entered it: speech to text ('transcription') or text to speech ('speech'), and a speech model's voices. */
export type AudioCapabilities = { task: 'transcription' | 'speech' | null; voices: string[] };

export function audioCapabilitiesOf(row: Pick<ModelRow, 'capabilities'>): AudioCapabilities {
  const c = (row.capabilities ?? {}) as Record<string, unknown>;
  const task = c.task === 'transcription' || c.task === 'speech' ? c.task : null;
  const voices = Array.isArray(c.voices) ? c.voices.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
  return { task, voices };
}

/**
 * What a video model does, as an administrator entered it: the lengths (seconds)
 * and sizes it makes, the first of each being the default, and whether it can
 * start from a still image. Empty lists mean the server's own default is used.
 */
export type VideoCapabilities = { task: 'generation' | null; durations: number[]; sizes: string[]; fromImage: boolean };

export function videoCapabilitiesOf(row: Pick<ModelRow, 'capabilities'>): VideoCapabilities {
  const c = (row.capabilities ?? {}) as Record<string, unknown>;
  const durations = Array.isArray(c.durations) ? c.durations.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 120).slice(0, 8) : [];
  const sizes = Array.isArray(c.sizes) ? c.sizes.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  return { task: c.task === 'generation' ? 'generation' : null, durations, sizes, fromImage: c.fromImage === true };
}

/** A chat model an administrator marked as able to watch video. */
export const readsVideo = (row: Pick<ModelRow, 'capabilities' | 'modality'>) => row.modality === 'text' && (row.capabilities as Record<string, unknown> | null)?.video === true;

/** What an image model can do, as an administrator entered it. */
export type ImageCapabilities = { generate: boolean; edit: boolean; sizes: string[]; maxImages: number };

export function imageCapabilitiesOf(row: Pick<ModelRow, 'capabilities'>): ImageCapabilities {
  const c = (row.capabilities ?? {}) as Record<string, unknown>;
  const sizes = Array.isArray(c.sizes) ? c.sizes.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  const max = typeof c.maxImages === 'number' && Number.isInteger(c.maxImages) ? Math.min(Math.max(c.maxImages, 1), 4) : 1;
  return { generate: c.generate === true, edit: c.edit === true, sizes, maxImages: max };
}

function toOption(row: ModelRow, ctx: RoutingContext, entitled: ReadonlySet<string> | null): ModelOption {
  const deployments = deploymentsOf(row, ctx);
  const primary = ctx.registry.get(row.provider);
  return {
    id: row.id,
    name: row.display_name,
    description: row.description,
    intendedUse: row.intended_use,
    category: row.category as ModelCategory,
    capabilities: capabilitiesOf(row, deployments),
    contextWindow: row.context_window,
    available: row.enabled && deployments.length > 0,
    isTest: deployments.length > 0 ? deployments.every((d) => d.kind === 'test') : !!primary?.isTest,
    locked: !!entitled && !entitled.has(row.id),
  };
}

/** Enabled models, visible under the caller's own access rules. `modality` narrows them to text or image models. */
export async function enabledModels(supabase: Client, modality?: 'text' | 'image'): Promise<ModelRow[]> {
  let q = supabase.from('ai_models').select(MODEL_COLUMNS).eq('enabled', true);
  if (modality) q = q.eq('modality', modality);
  const { data } = await q.order('sort').order('display_name');
  return (data ?? []) as ModelRow[];
}

/** A provider that is set up, switched on and approved, whatever it's used for. */
export const providerReady = (c: AiConnection | null | undefined): c is AiConnection => !!c?.configured && c.enabled && c.authorised;

function voiceAvailability(settings: AiSettings | null, connected: boolean, registry: Registry) {
  if (!settings) return { dictation: false, voiceMode: false, voices: [] as string[] };
  const stt = registry.get(settings.stt_provider);
  const tts = registry.get(settings.tts_provider);
  const dictation = settings.dictation_enabled && providerReady(stt) && !!stt.stt && settings.stt_model !== '';
  const speech = providerReady(tts) && !!tts.tts && settings.tts_model !== '' && settings.tts_voices.length > 0;
  return { dictation, voiceMode: dictation && speech && connected && settings.voice_mode_enabled, voices: speech ? settings.tts_voices : [] };
}

/** Everything the interface needs about AI for this person. */
export async function loadCatalog(supabase: Client, profile: Profile): Promise<AiCatalog> {
  const admin = createAdminClient();
  const [rows, ctx, plan] = await Promise.all([
    enabledModels(supabase, 'text'),
    loadRoutingContext(),
    admin && profile.current_workspace_id ? loadEntitlements(admin, profile.current_workspace_id) : Promise.resolve(null),
  ]);
  // Without a readable plan nothing can be offered: access is never assumed.
  if (!plan) return NOT_CONNECTED;
  const settings = ctx.settings;
  const models = rows.map((r) => toOption(r, ctx, plan.models));
  const features = [...plan.features];
  const planInfo = { name: plan.plan.name, tier: plan.plan.tier };
  const connected = models.some((m) => m.available && !m.locked);
  if (!connected) return { ...NOT_CONNECTED, models, plan: planInfo, features };
  const auto = settings?.auto_enabled ?? true;
  const partial: AiCatalog = { ...NOT_CONNECTED, connected, auto, models, plan: planInfo, features };
  const platformDefault =
    settings?.default_model && selectionAvailable(partial, settings.default_model)
      ? settings.default_model
      : auto
        ? AUTO
        : models.find((m) => m.available && !m.locked)!.id;
  const voice = plan.features.has('audio') ? voiceAvailability(settings, connected, ctx.registry) : { dictation: false, voiceMode: false, voices: [] };
  return {
    ...partial,
    initialSelection: selectionAvailable(partial, profile.preferred_model) ? profile.preferred_model : platformDefault,
    voice,
    prefs: {
      voiceName: profile.voice_name && voice.voices.includes(profile.voice_name) ? profile.voice_name : (voice.voices[0] ?? null),
      speakReplies: profile.speak_replies,
      dictationAutosend: profile.dictation_autosend,
      voiceAutoEnd: profile.voice_auto_end,
      brainDefault: profile.brain_default,
    },
  };
}

// ─────────────────────────── Routing ───────────────────────────

export type Resolved =
  | {
      ok: true;
      model: ModelRow;
      /** Where the model can run, in the order to try them (never empty). */
      deployments: Deployment[];
      routing: string;
      /** Whether to try the next deployment when one fails before replying. */
      failover: boolean;
    }
  | { ok: false; code: 'model_unavailable' | 'no_model' | 'needs_capability' | 'not_in_plan'; message: string };

const hasWord = (text: string, words: string[]) => words.some((w) => w && new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));

/** Which kind of request this is, for DAZUVO Auto. Deterministic and configurable by administrators. */
export function classify(prompt: string, settings: Pick<AiSettings, 'reasoning_keywords' | 'creative_keywords' | 'long_prompt_chars'> | null): ModelCategory {
  const s = settings ?? { reasoning_keywords: [], creative_keywords: [], long_prompt_chars: 600 };
  if (hasWord(prompt, s.creative_keywords)) return 'creative';
  if (prompt.length >= s.long_prompt_chars || hasWord(prompt, s.reasoning_keywords)) return 'reasoning';
  return 'fast';
}

/**
 * Picks the model for a request. A chosen model is used as chosen or refused
 * with an explanation; it is never swapped silently. DAZUVO Auto picks by
 * request type and records how it chose (e.g. "auto:reasoning", or
 * "auto:reasoning:fallback" when the assigned model was unavailable).
 */
export async function resolveModel(
  supabase: Client,
  input: {
    selection: string;
    prompt: string;
    needs: { attachments: boolean; webSearch: boolean };
    /** Restricts the choice to these model IDs (an API key's model allow-list). */
    allowed?: ReadonlySet<string> | null;
    /** The models the workspace's plan includes. A chosen model outside it is refused; Auto stays inside it. */
    entitled: ReadonlySet<string>;
  },
): Promise<Resolved> {
  const [all, ctx] = await Promise.all([enabledModels(supabase, 'text'), loadRoutingContext()]);
  const settings = ctx.settings;
  const rows = input.allowed ? all.filter((r) => input.allowed!.has(r.id)) : all;
  type Candidate = { row: ModelRow; deployments: Deployment[] };
  // A request that asks for web research can only go to deployments that offer it.
  const usable: Candidate[] = rows
    .map((row) => ({ row, all: deploymentsOf(row, ctx) }))
    .filter((x) => x.all.length > 0)
    .map((x) => ({ row: x.row, deployments: input.needs.webSearch ? x.all.filter((d) => d.connection.supportsWebSearch) : x.all }));
  const fits = (x: Candidate) => {
    const caps = capabilitiesOf(x.row, x.deployments);
    return x.deployments.length > 0 && (!input.needs.attachments || caps.attachments) && (!input.needs.webSearch || caps.webSearch);
  };
  if (!usable.length) return { ok: false, code: 'no_model', message: 'DAZUVO’s AI isn’t connected yet.' };
  const ok = (x: Candidate, routing: string): Resolved => ({ ok: true, model: x.row, deployments: x.deployments, routing, failover: ctx.failover });

  if (input.selection !== AUTO) {
    if (!input.entitled.has(input.selection)) {
      const name = rows.find((r) => r.id === input.selection)?.display_name;
      if (name) return { ok: false, code: 'not_in_plan', message: lockedModelMessage(name) };
    }
    const chosen = usable.find((x) => x.row.id === input.selection);
    if (!chosen) {
      const name = rows.find((r) => r.id === input.selection)?.display_name;
      return {
        ok: false,
        code: 'model_unavailable',
        message: `${name ? `${name} isn’t` : 'The model chosen for this conversation isn’t'} available right now. Choose another model to continue.`,
      };
    }
    if (!fits(chosen)) {
      return {
        ok: false,
        code: 'needs_capability',
        message: input.needs.attachments ? `${chosen.row.display_name} can’t read attached files. Choose a model that can, or remove the files.` : `${chosen.row.display_name} can’t research the web.`,
      };
    }
    return ok(chosen, 'chosen');
  }

  if (settings && !settings.auto_enabled) return { ok: false, code: 'model_unavailable', message: 'DAZUVO Auto is switched off. Choose a model to continue.' };
  const category = classify(input.prompt, settings);
  const assigned = settings?.[`route_${category}` as 'route_fast' | 'route_reasoning' | 'route_creative'] ?? null;
  const inPlan = usable.filter((x) => input.entitled.has(x.row.id));
  if (!inPlan.length) return { ok: false, code: 'model_unavailable', message: 'None of the models in this workspace’s plan is available right now.' };
  const candidates = inPlan.filter(fits);
  if (!candidates.length) {
    return { ok: false, code: 'needs_capability', message: input.needs.attachments ? 'None of the available models can read attached files.' : 'None of the available models can research the web.' };
  }
  const pick =
    candidates.find((x) => x.row.id === assigned) ??
    candidates.find((x) => x.row.category === category) ??
    candidates.find((x) => x.row.id === settings?.default_model) ??
    candidates[0]!;
  const exact = pick.row.id === assigned || (!assigned && pick.row.category === category);
  return ok(pick, `auto:${category}${exact ? '' : ':fallback'}`);
}

// ─────────────────────────── Usage ───────────────────────────

export type AiEvent = {
  userId: string | null;
  workspaceId?: string | null;
  conversationId?: string | null;
  kind: 'chat' | 'transcription' | 'speech' | 'image_generation' | 'image_edit' | 'video_generation' | 'video_understanding';
  provider: string;
  model: string;
  modelRef?: string | null;
  selection?: string | null;
  status: 'ok' | 'error' | 'stopped';
  inputTokens?: number;
  outputTokens?: number;
  audioMs?: number;
  characters?: number;
  latencyMs?: number;
  error?: string;
  /** Request log fields. Dashboard requests leave most of these empty. */
  requestId?: string;
  source?: 'dashboard' | 'api';
  apiKeyId?: string | null;
  endpoint?: string;
  requestedModel?: string;
  httpStatus?: number;
  errorCode?: string;
  /** Which deployment served the request. */
  routeId?: string | null;
  providerKind?: 'self_hosted' | 'external' | 'test';
  deploymentFallback?: boolean;
  attempts?: number;
  /** The prompt included the workspace's Business Brain. */
  businessContext?: boolean;
  /** Images the request produced. */
  images?: number;
  /** Length of video made or watched. */
  videoMs?: number;
  /** The credits held for this request (reserveCredits). Recording it settles the hold, or releases it if the request failed. */
  reservationId?: string | null;
};

/**
 * Records one AI request: a row in the request log (ai_requests) for every
 * request, and for a request that reached a model, a usage record (ai_usage)
 * with what it used and what it cost. Never stores content.
 */
export async function recordAiEvent(e: AiEvent) {
  const admin = createAdminClient();
  if (!admin) return;
  const requestId = e.requestId ?? randomUUID();
  // Requests refused before any model was chosen ('none') used nothing.
  const served = e.provider !== 'none';
  const providerKind = e.providerKind ?? (served ? (await loadConnections()).get(e.provider)?.kind : undefined);
  const quantities = { inputTokens: e.inputTokens, outputTokens: e.outputTokens, images: e.images, audioMs: e.audioMs, videoMs: e.videoMs, characters: e.characters, processingMs: e.latencyMs };
  // Credits first, so a failure to write the log doesn't leave a hold behind.
  if (e.reservationId) {
    const charge = served && (e.status === 'ok' || (e.status === 'stopped' && usedAnything(quantities)));
    await (charge ? settleCredits(admin, e.reservationId, quantities) : releaseCredits(admin, e.reservationId));
  }
  const costing = served ? await costOf(admin, e.kind, e.provider, providerKind, e.model, quantities).catch((err) => (console.error('[ai] costing failed:', err), null)) : null;
  const cost = costing ? (costing.providerCost ?? costing.selfHostedCost) : null;
  const { error } = await admin.from('ai_requests').insert({
    user_id: e.userId,
    workspace_id: e.workspaceId ?? null,
    conversation_id: e.conversationId ?? null,
    kind: e.kind,
    provider: e.provider.slice(0, 40),
    model: e.model.slice(0, 200),
    model_ref: e.modelRef ?? null,
    selection: e.selection?.slice(0, 40) ?? null,
    status: e.status,
    input_tokens: e.inputTokens ?? null,
    output_tokens: e.outputTokens ?? null,
    audio_ms: e.audioMs ?? null,
    characters: e.characters ?? null,
    latency_ms: e.latencyMs ?? null,
    cost_estimate: cost,
    error: e.error?.slice(0, 500) ?? null,
    request_id: requestId,
    source: e.source ?? 'dashboard',
    api_key_id: e.apiKeyId ?? null,
    endpoint: e.endpoint?.slice(0, 80) ?? null,
    requested_model: e.requestedModel?.slice(0, 80) ?? null,
    http_status: e.httpStatus ?? null,
    error_code: e.errorCode?.slice(0, 60) ?? null,
    route_id: e.routeId ?? null,
    provider_kind: providerKind ?? null,
    deployment_fallback: e.deploymentFallback ?? false,
    business_context: e.businessContext ?? false,
    image_count: e.images ?? null,
    video_ms: e.videoMs ?? null,
    attempts: Math.min(Math.max(e.attempts ?? 1, 1), 10),
  });
  if (error) return console.error('[ai] request log failed:', error.message);
  if (!served) return;
  const { error: usageError } = await admin.from('ai_usage').insert({
    request_id: requestId,
    workspace_id: e.workspaceId ?? null,
    user_id: e.userId,
    api_key_id: e.apiKeyId ?? null,
    source: e.source ?? 'dashboard',
    kind: e.kind,
    modality: MODALITY[e.kind],
    status: e.status,
    requested_model: e.requestedModel?.slice(0, 80) ?? null,
    model: e.model.slice(0, 200),
    model_ref: e.modelRef ?? null,
    provider: e.provider.slice(0, 40),
    provider_kind: providerKind ?? null,
    deployment_fallback: e.deploymentFallback ?? false,
    attempts: Math.min(Math.max(e.attempts ?? 1, 1), 20),
    input_tokens: e.inputTokens ?? null,
    output_tokens: e.outputTokens ?? null,
    images: e.images ?? null,
    audio_ms: e.audioMs ?? null,
    video_ms: e.videoMs ?? null,
    characters: e.characters ?? null,
    processing_ms: e.latencyMs ?? null,
    cost_basis: costing?.basis ?? 'unpriced',
    provider_cost_usd: costing?.providerCost ?? null,
    self_hosted_cost_usd: costing?.selfHostedCost ?? null,
    price: (costing?.price ?? { missing: 'costing_failed' }) as never,
  });
  if (usageError) console.error('[ai] usage record failed:', usageError.message);
}
