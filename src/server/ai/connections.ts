import 'server-only';
import { modelServerConfig } from '@/server/env';
import { createAdminClient } from '@/server/supabase/admin';
import { compatibleConnection } from './adapters/compatible';
import { providerUrlProblem } from './providerUrl';
import { createTestChat } from './testProvider';
import type { AiConnection, ConnectionBase, ProviderHealth } from './types';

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
  timeout_ms: number;
};
type HealthRow = { provider_id: string; status: string; checked_at: string; source: string; latency_ms: number | null; error: string | null; models: string[] | null };

function toHealth(h: HealthRow | undefined): ProviderHealth | null {
  if (!h) return null;
  return {
    status: h.status === 'healthy' ? 'healthy' : 'down',
    checkedAt: h.checked_at,
    source: h.source === 'check' ? 'check' : 'request',
    latencyMs: h.latency_ms,
    error: h.error,
    models: h.models,
  };
}

function fromRow(row: ProviderRow, health: ProviderHealth | null): AiConnection {
  const meta = {
    kind: row.kind === 'external' ? ('external' as const) : ('self_hosted' as const),
    builtin: row.builtin,
    enabled: row.enabled,
    authorised: row.kind === 'external' ? row.authorised : true,
    health,
  };
  let base: ConnectionBase;
  let problem: string | undefined;
  if (row.builtin) {
    base = compatibleConnection(row.id, row.label, modelServerConfig() && { ...modelServerConfig()!, timeoutMs: row.timeout_ms });
    if (!base.configured) problem = 'DAZUVO_AI_BASE_URL isn’t set on this server.';
  } else {
    const urlProblem = row.base_url ? providerUrlProblem(row.base_url) : 'No address.';
    const apiKey = row.secret_env ? process.env[row.secret_env]?.trim() || undefined : undefined;
    if (urlProblem) problem = urlProblem;
    else if (row.secret_env && !apiKey) problem = `${row.secret_env} isn’t set on this server.`;
    base = compatibleConnection(row.id, row.label, problem ? null : { baseUrl: row.base_url!, apiKey, timeoutMs: row.timeout_ms });
  }
  return { ...base, ...meta, problem };
}

/** The built-in provider as it is with no database (local scripts, or before the registry migration). */
function builtinFallback(): AiConnection {
  return fromRow({ id: BUILTIN_ID, label: 'DAZUVO model server', kind: 'self_hosted', builtin: true, base_url: null, secret_env: null, enabled: true, authorised: true, timeout_ms: 60_000 }, null);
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
  const [{ data: rows, error }, { data: health }] = await Promise.all([
    admin.from('ai_providers').select('id, label, kind, builtin, base_url, secret_env, enabled, authorised, timeout_ms').order('builtin', { ascending: false }).order('label'),
    admin.from('provider_health').select('provider_id, status, checked_at, source, latency_ms, error, models'),
  ]);
  if (error || !rows) {
    if (error) console.error('[ai] provider registry unavailable:', error.message);
    return registryOf([builtinFallback(), testConnection()]);
  }
  const byId = new Map((health ?? []).map((h) => [h.provider_id, h as HealthRow]));
  return registryOf([...rows.map((r) => fromRow(r as ProviderRow, toHealth(byId.get(r.id)))), testConnection()]);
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
