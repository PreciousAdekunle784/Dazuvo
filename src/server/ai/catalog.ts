import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables } from '@/lib/database.types';
import { AUTO, NOT_CONNECTED, selectionAvailable, type AiCatalog, type ModelCapabilities, type ModelCategory, type ModelOption } from '@/lib/ai';
import { createAdminClient } from '@/server/supabase/admin';
import type { Profile } from '@/server/auth/session';
import { getConnection } from './connections';
import type { AiConnection } from './types';

type Client = SupabaseClient<Database>;
export type ModelRow = Tables<'ai_models'>;
export type AiSettings = Tables<'ai_settings'>;

const MODEL_COLUMNS =
  'id, provider, model_id, slug, display_name, description, intended_use, category, capabilities, context_window, input_cost_per_mtok, output_cost_per_mtok, enabled, sort, created_at, updated_at';

/** Platform AI settings, read with the service role (people can't read them directly). */
export async function loadAiSettings(): Promise<AiSettings | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  const { data } = await admin.from('ai_settings').select('*').eq('id', true).maybeSingle();
  return data;
}

export function capabilitiesOf(row: Pick<ModelRow, 'capabilities'>, connection: AiConnection | null): ModelCapabilities {
  const c = (row.capabilities ?? {}) as Record<string, unknown>;
  return { attachments: c.attachments === true, webSearch: c.webSearch === true && !!connection?.supportsWebSearch };
}

export function isUsable(connection: AiConnection | null): connection is AiConnection {
  return !!connection?.configured && !!connection.chat;
}

function toOption(row: ModelRow): ModelOption {
  const connection = getConnection(row.provider);
  return {
    id: row.id,
    name: row.display_name,
    description: row.description,
    intendedUse: row.intended_use,
    category: row.category as ModelCategory,
    capabilities: capabilitiesOf(row, connection),
    contextWindow: row.context_window,
    available: row.enabled && isUsable(connection),
    isTest: !!connection?.isTest,
  };
}

/** Enabled models, visible under the caller's own access rules. */
export async function enabledModels(supabase: Client): Promise<ModelRow[]> {
  const { data } = await supabase.from('ai_models').select(MODEL_COLUMNS).eq('enabled', true).order('sort').order('display_name');
  return (data ?? []) as ModelRow[];
}

function voiceAvailability(settings: AiSettings | null, connected: boolean) {
  if (!settings) return { dictation: false, voiceMode: false, voices: [] as string[] };
  const stt = getConnection(settings.stt_provider);
  const tts = getConnection(settings.tts_provider);
  const dictation = settings.dictation_enabled && !!stt?.configured && !!stt.stt && settings.stt_model !== '';
  const speech = !!tts?.configured && !!tts.tts && settings.tts_model !== '' && settings.tts_voices.length > 0;
  return { dictation, voiceMode: dictation && speech && connected && settings.voice_mode_enabled, voices: speech ? settings.tts_voices : [] };
}

/** Everything the interface needs about AI for this person. */
export async function loadCatalog(supabase: Client, profile: Profile): Promise<AiCatalog> {
  const [rows, settings] = await Promise.all([enabledModels(supabase), loadAiSettings()]);
  const models = rows.map(toOption);
  const connected = models.some((m) => m.available);
  if (!connected) return { ...NOT_CONNECTED, models, voice: { dictation: false, voiceMode: false, voices: [] } };
  const auto = settings?.auto_enabled ?? true;
  const partial: AiCatalog = { ...NOT_CONNECTED, connected, auto, models };
  const platformDefault =
    settings?.default_model && selectionAvailable(partial, settings.default_model)
      ? settings.default_model
      : auto
        ? AUTO
        : models.find((m) => m.available)!.id;
  const voice = voiceAvailability(settings, connected);
  return {
    ...partial,
    initialSelection: selectionAvailable(partial, profile.preferred_model) ? profile.preferred_model : platformDefault,
    voice,
    prefs: {
      voiceName: profile.voice_name && voice.voices.includes(profile.voice_name) ? profile.voice_name : (voice.voices[0] ?? null),
      speakReplies: profile.speak_replies,
      dictationAutosend: profile.dictation_autosend,
      voiceAutoEnd: profile.voice_auto_end,
    },
  };
}

// ─────────────────────────── Routing ───────────────────────────

export type Resolved = { ok: true; model: ModelRow; connection: AiConnection; routing: string } | { ok: false; code: 'model_unavailable' | 'no_model' | 'needs_capability'; message: string };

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
  },
): Promise<Resolved> {
  const [all, settings] = await Promise.all([enabledModels(supabase), loadAiSettings()]);
  const rows = input.allowed ? all.filter((r) => input.allowed!.has(r.id)) : all;
  const usable = rows
    .map((row) => ({ row, connection: getConnection(row.provider) }))
    .filter((x): x is { row: ModelRow; connection: AiConnection } => isUsable(x.connection));
  const fits = (x: { row: ModelRow; connection: AiConnection }) => {
    const caps = capabilitiesOf(x.row, x.connection);
    return (!input.needs.attachments || caps.attachments) && (!input.needs.webSearch || caps.webSearch);
  };
  if (!usable.length) return { ok: false, code: 'no_model', message: 'DAZUVO’s AI isn’t connected yet.' };

  if (input.selection !== AUTO) {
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
    return { ok: true, model: chosen.row, connection: chosen.connection, routing: 'chosen' };
  }

  if (settings && !settings.auto_enabled) return { ok: false, code: 'model_unavailable', message: 'DAZUVO Auto is switched off. Choose a model to continue.' };
  const category = classify(input.prompt, settings);
  const assigned = settings?.[`route_${category}` as 'route_fast' | 'route_reasoning' | 'route_creative'] ?? null;
  const candidates: { row: ModelRow; connection: AiConnection }[] = usable.filter(fits);
  if (!candidates.length) {
    return { ok: false, code: 'needs_capability', message: input.needs.attachments ? 'None of the available models can read attached files.' : 'None of the available models can research the web.' };
  }
  const pick =
    candidates.find((x) => x.row.id === assigned) ??
    candidates.find((x) => x.row.category === category) ??
    candidates.find((x) => x.row.id === settings?.default_model) ??
    candidates[0]!;
  const exact = pick.row.id === assigned || (!assigned && pick.row.category === category);
  return { ok: true, model: pick.row, connection: pick.connection, routing: `auto:${category}${exact ? '' : ':fallback'}` };
}

// ─────────────────────────── Usage ───────────────────────────

export type AiEvent = {
  userId: string | null;
  workspaceId?: string | null;
  conversationId?: string | null;
  kind: 'chat' | 'transcription' | 'speech';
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
  costs?: { input: number | null; output: number | null };
  /** Request log fields. Dashboard requests leave most of these empty. */
  requestId?: string;
  source?: 'dashboard' | 'api';
  apiKeyId?: string | null;
  endpoint?: string;
  requestedModel?: string;
  httpStatus?: number;
  errorCode?: string;
};

/** Records one AI request in the request log (ai_requests), for usage and failure monitoring. Never stores content. */
export async function recordAiEvent(e: AiEvent) {
  const admin = createAdminClient();
  if (!admin) return;
  const cost =
    e.costs && (e.inputTokens || e.outputTokens)
      ? ((e.inputTokens ?? 0) * Number(e.costs.input ?? 0) + (e.outputTokens ?? 0) * Number(e.costs.output ?? 0)) / 1_000_000
      : null;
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
    ...(e.requestId && { request_id: e.requestId }),
    source: e.source ?? 'dashboard',
    api_key_id: e.apiKeyId ?? null,
    endpoint: e.endpoint?.slice(0, 80) ?? null,
    requested_model: e.requestedModel?.slice(0, 80) ?? null,
    http_status: e.httpStatus ?? null,
    error_code: e.errorCode?.slice(0, 60) ?? null,
  });
  if (error) console.error('[ai] usage record failed:', error.message);
}
