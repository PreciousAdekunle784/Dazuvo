import 'server-only';
import { modelServerConfig } from '@/server/env';
import { createAdminClient } from '@/server/supabase/admin';
import { compatibleConnection } from './adapters/compatible';
import { providerUrlProblem } from './providerUrl';
import { runpodUrlProblem } from './adapters/runpodRules';
import { createTestChat } from './testProvider';
import type { AiConnection, ConnectionBase, InferenceServer, ProviderHealth } from './types';

/**
 * The providers this deployment can send model requests to.
 *
 *   dazuvo   built in: DAZUVO's own model server (DAZUVO_AI_BASE_URL, DAZUVO_AI_API_KEY)
 *   <id>     registered by platform admins in ai_providers: self-hosted servers
 *            or approved external providers, each with an address and the name of
 *            the environment variable holding its key (DAZUVO_PROVIDER_KEY_…)
 *   test     a labelled echo for development and tests, never available in production
 *
 * A provider is used only when it is configured, switched on and, if external,
 * approved (see isUsable in routing.ts).
 */
export const TEST_ID = 'test';
const BUILTIN_ID = 'dazuvo';

function testConnectionAllowed() {
  return process.env.NODE_ENV !== 'production' && process.env.DAZUVO_TEST_AI === 'true';
}

function testConnection(): AiConnection {
  const allowed = testConnectionAllowed();
  return {
    id: TEST_ID,
    label: 'Test provider (not AI, development only)',
    kind: 'test',
    builtin: true,
    adapter: 'openai_compatible',
    timeoutMs: 60_000,
    startTimeoutMs: 60_000,
    server: null,
    configured: allowed,
    problem: allowed ? undefined : 'Only available in development with DAZUVO_TEST_AI=true.',
    enabled: true,
    authorised: true,
    health: null,
    supportsWebSearch: true,
    isTest: true,
    offers: ['chat'],
    ...(allowed && { chat: createTestChat() }),
  };
}

type ProviderRow = {
  id: string;
  label: string;
  kind: string;
  builtin: boolean;
  base_url: string | null;
  secret_env: string | null;
  enabled: boolean;
  authorised: boolean;
  adapter: string;
  timeout_ms: number;
  start_timeout_ms: number;
};
type HealthRow = {
  provider_id: string;
  status: string;
  checked_at: string;
  source: string;
  latency_ms: number | null;
  error: string | null;
  models: string[] | null;
  running_requests: number | null;
  waiting_requests: number | null;
  kv_cache_usage: number | null;
  load_at: string | null;
};
type ServerRow = {
  provider_id: string;
  hosting: string;
  gpu_type: string;
  gpu_count: number | null;
  region: string;
  max_concurrency: number | null;
  hourly_cost_usd: number | string | null;
  notes: string;
};

function toServer(r: ServerRow | undefined): InferenceServer | null {
  if (!r) return null;
  return {
    hosting: r.hosting,
    gpuType: r.gpu_type,
    gpuCount: r.gpu_count,
    region: r.region,
    maxConcurrency: r.max_concurrency,
    hourlyCostUsd: r.hourly_cost_usd === null ? null : Number(r.hourly_cost_usd),
    notes: r.notes,
  };
}

function toHealth(h: HealthRow | undefined): ProviderHealth | null {
  if (!h) return null;
  return {
    status: h.status === 'healthy' ? 'healthy' : 'down',
    checkedAt: h.checked_at,
    source: h.source === 'check' || h.source === 'poll' ? h.source : 'request',
    latencyMs: h.latency_ms,
    error: h.error,
    models: h.models,
    load: h.load_at ? { running: h.running_requests, waiting: h.waiting_requests, kvCache: h.kv_cache_usage, at: h.load_at } : null,
  };
}

function fromRow(row: ProviderRow, health: ProviderHealth | null, server: InferenceServer | null): AiConnection {
  const vllm = row.adapter === 'vllm' && row.kind === 'self_hosted';
  const runpod = row.adapter === 'runpod_serverless' && row.kind === 'self_hosted' && !row.builtin;
  const meta = {
    kind: row.kind === 'external' ? ('external' as const) : ('self_hosted' as const),
    builtin: row.builtin,
    adapter: vllm ? ('vllm' as const) : runpod ? ('runpod_serverless' as const) : ('openai_compatible' as const),
    timeoutMs: row.timeout_ms,
    startTimeoutMs: Math.min(row.start_timeout_ms, row.timeout_ms),
    server: row.kind === 'self_hosted' ? server : null,
    enabled: row.enabled,
    authorised: row.kind === 'external' ? row.authorised : true,
    health,
  };
  const timeouts = { timeoutMs: meta.timeoutMs, startTimeoutMs: meta.startTimeoutMs };
  let base: ConnectionBase;
  let problem: string | undefined;
  if (row.builtin) {
    base = compatibleConnection(row.id, row.label, modelServerConfig() && { ...modelServerConfig()!, ...timeouts }, { vllm });
    if (!base.configured) problem = 'DAZUVO_AI_BASE_URL isn’t set on this server.';
  } else {
    const urlProblem = row.base_url ? providerUrlProblem(row.base_url) ?? (runpod ? runpodUrlProblem(row.base_url) : null) : 'No address.';
    const apiKey = row.secret_env ? process.env[row.secret_env]?.trim() || undefined : undefined;
    if (urlProblem) problem = urlProblem;
    else if (row.secret_env && !apiKey) problem = `${row.secret_env} isn’t set on this server.`;
    base = compatibleConnection(row.id, row.label, problem ? null : { baseUrl: row.base_url!, apiKey, ...timeouts }, { vllm, runpod });
  }
  return { ...base, ...meta, problem };
}

/** The built-in provider as it is with no database (local scripts, or before the registry migration). */
function builtinFallback(): AiConnection {
  return fromRow(
    { id: BUILTIN_ID, label: 'DAZUVO model server', kind: 'self_hosted', builtin: true, base_url: null, secret_env: null, enabled: true, authorised: true, adapter: 'openai_compatible', timeout_ms: 60_000, start_timeout_ms: 20_000 },
    null,
    null,
  );
}

export type Registry = {
  get(id: string): AiConnection | null;
  list(): AiConnection[];
};

function registryOf(connections: AiConnection[]): Registry {
  const map = new Map(connections.map((c) => [c.id, c]));
  return { get: (id) => map.get(id) ?? null, list: () => [...map.values()] };
}

// A short cache: providers and their health change rarely, and every request needs them.
// Tests set DAZUVO_PROVIDER_CACHE_MS=0 to see their changes at once.
const TTL_MS = Number(process.env.DAZUVO_PROVIDER_CACHE_MS ?? 5_000);
let cached: { at: number; registry: Promise<Registry> } | null = null;

async function load(): Promise<Registry> {
  const admin = createAdminClient();
  if (!admin) return registryOf([builtinFallback(), testConnection()]);
  const [{ data: rows, error }, { data: health }, { data: servers }] = await Promise.all([
    admin
      .from('ai_providers')
      .select('id, label, kind, builtin, base_url, secret_env, enabled, authorised, adapter, timeout_ms, start_timeout_ms')
      .order('builtin', { ascending: false })
      .order('label'),
    admin.from('provider_health').select('provider_id, status, checked_at, source, latency_ms, error, models, running_requests, waiting_requests, kv_cache_usage, load_at'),
    admin.from('inference_servers').select('provider_id, hosting, gpu_type, gpu_count, region, max_concurrency, hourly_cost_usd, notes'),
  ]);
  if (error || !rows) {
    if (error) console.error('[ai] provider registry unavailable:', error.message);
    return registryOf([builtinFallback(), testConnection()]);
  }
  const byId = new Map((health ?? []).map((h) => [h.provider_id, h as HealthRow]));
  const serverOf = new Map((servers ?? []).map((v) => [v.provider_id, v as ServerRow]));
  return registryOf([...rows.map((r) => fromRow(r as ProviderRow, toHealth(byId.get(r.id)), toServer(serverOf.get(r.id)))), testConnection()]);
}

/** Every provider this deployment knows, with configuration, approval and last known health. */
export function loadConnections(opts: { fresh?: boolean } = {}): Promise<Registry> {
  if (!opts.fresh && cached && Date.now() - cached.at < TTL_MS) return cached.registry;
  const registry = load();
  cached = { at: Date.now(), registry };
  registry.catch(() => (cached = null));
  return registry;
}

/** Drops the cache after an administrator changes providers. Other server instances catch up within seconds. */
export function invalidateConnections() {
  cached = null;
}
