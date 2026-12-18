import 'server-only';
import { after } from 'next/server';
import { createAdminClient } from '@/server/supabase/admin';
import { asStrategy, type Strategy } from '@/lib/routing';
import type { Registry } from './connections';
import { AiProviderError, type AiConnection, type AiStreamEvent, type AiStreamInput, type ProviderKind } from './types';

/**
 * Hybrid routing: which server answers a request for a model.
 *
 * A model has a primary deployment (ai_models.provider + model_id) and may have
 * more (model_routes), on DAZUVO's own servers or on approved external
 * providers. The routing strategy orders them:
 *
 *   self_hosted_first  DAZUVO's servers, then approved external providers
 *   provider_first     approved external providers, then DAZUVO's servers
 *   self_hosted_only   DAZUVO's servers only; the request never leaves them
 *
 * Within a group, deployments are ordered by health (a provider that failed in
 * the last minute goes last), then the administrator's priority, then the
 * latency measured at the last health check. If a deployment fails before it
 * has sent any text, the next one is tried (when failover is on), and the
 * request log records which deployment answered and how many were tried. The
 * model never changes here: every deployment serves the same registered model.
 */

export { STRATEGIES, STRATEGY_LABEL, asStrategy, type Strategy } from '@/lib/routing';

/** How long a provider that just failed is tried last. */
const COOL_DOWN_MS = 60_000;
/** At most this many deployments are tried for one request. */
export const MAX_ATTEMPTS = 3;

export type RouteRow = { id: string; model_id: string; provider: string; provider_model_id: string; priority: number; enabled: boolean };

export type Deployment = {
  connection: AiConnection;
  /** The model's ID on that provider. */
  providerModelId: string;
  /** model_routes.id, or null for the model's primary deployment. */
  routeId: string | null;
  priority: number;
  kind: ProviderKind;
};

/** Configured, switched on, approved if external, and able to chat. */
export function isUsable(connection: AiConnection | null | undefined): connection is AiConnection {
  return !!connection?.configured && connection.enabled && connection.authorised && !!connection.chat;
}

function coolingDown(c: AiConnection) {
  return c.health?.status === 'down' && Date.now() - Date.parse(c.health.checkedAt) < COOL_DOWN_MS;
}

/** Self-hosted, test and external providers, grouped by the strategy; null means "never". */
function group(kind: ProviderKind, strategy: Strategy): number | null {
  const own = kind !== 'external';
  if (strategy === 'self_hosted_only') return own ? 0 : null;
  if (strategy === 'provider_first') return own ? 1 : 0;
  return own ? 0 : 1;
}

/** The usable deployments of a model, in the order they should be tried. */
export function deploymentsFor(
  model: { id: string; provider: string; model_id: string; routing_strategy: string | null },
  routes: RouteRow[],
  registry: Registry,
  platformStrategy: Strategy,
): Deployment[] {
  const strategy = asStrategy(model.routing_strategy) ?? platformStrategy;
  const all = [
    { provider: model.provider, providerModelId: model.model_id, routeId: null as string | null, priority: 0 },
    ...routes
      .filter((r) => r.model_id === model.id && r.enabled)
      .map((r) => ({ provider: r.provider, providerModelId: r.provider_model_id, routeId: r.id as string | null, priority: r.priority })),
  ];
  const seen = new Set<string>();
  return all
    .map((d) => ({ ...d, connection: registry.get(d.provider) }))
    .filter((d): d is typeof d & { connection: AiConnection } => isUsable(d.connection))
    .filter((d) => {
      const key = `${d.provider}\u0000${d.providerModelId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((d) => ({ connection: d.connection, providerModelId: d.providerModelId, routeId: d.routeId, priority: d.priority, kind: d.connection.kind, g: group(d.connection.kind, strategy) }))
    .filter((d): d is typeof d & { g: number } => d.g !== null)
    .sort(
      (a, b) =>
        a.g - b.g ||
        Number(coolingDown(a.connection)) - Number(coolingDown(b.connection)) ||
        a.priority - b.priority ||
        (a.connection.health?.latencyMs ?? Number.MAX_SAFE_INTEGER) - (b.connection.health?.latencyMs ?? Number.MAX_SAFE_INTEGER),
    )
    .map(({ g: _g, ...d }) => d);
}

// ─────────────────────────── Health from real requests ───────────────────────────

function schedule(task: () => Promise<unknown>) {
  try {
    after(task);
  } catch {
    // Outside a request (scripts): run now, without waiting.
    void task();
  }
}

/** Records what a real request showed about a provider. Writes only when the status changes. */
export function reportHealth(connection: AiConnection, ok: boolean, error?: string) {
  if (connection.kind === 'test') return;
  const status = ok ? 'healthy' : 'down';
  if (ok && connection.health?.status === 'healthy') return;
  if (!ok && coolingDown(connection)) return;
  // Keep this instance's view current until the registry cache refreshes.
  connection.health = { status, checkedAt: new Date().toISOString(), source: 'request', latencyMs: connection.health?.latencyMs ?? null, error: error ?? null, models: connection.health?.models ?? null };
  schedule(async () => {
    const admin = createAdminClient();
    if (!admin) return;
    const { error: e } = await admin
      .from('provider_health')
      .upsert({ provider_id: connection.id, status, checked_at: new Date().toISOString(), source: 'request', error: error?.slice(0, 300) ?? null }, { onConflict: 'provider_id' });
    if (e) console.error('[ai] health record failed:', e.message);
  });
}

// ─────────────────────────── Failover ───────────────────────────

/** Errors that say something about the deployment, not the request: another deployment may succeed. */
const RETRYABLE = new Set<AiProviderError['code']>(['unavailable', 'rate_limited', 'failed', 'auth', 'not_found']);

export type Outcome = {
  /** The deployment that answered (or the last one tried). */
  deployment: Deployment;
  attempts: number;
  /** True when a deployment other than the first one answered. */
  fallback: boolean;
};

/**
 * Streams a chat reply from the first deployment that works. Once text has
 * been sent, a failure ends the reply (switching servers mid-reply would
 * repeat or contradict it). `outcome` is updated as deployments are tried.
 */
export async function* streamChat(
  deployments: Deployment[],
  input: Omit<AiStreamInput, 'model'>,
  opts: { failover: boolean; outcome: Outcome },
): AsyncIterable<AiStreamEvent> {
  const tries = opts.failover ? deployments.slice(0, MAX_ATTEMPTS) : deployments.slice(0, 1);
  for (let i = 0; i < tries.length; i++) {
    const d = tries[i]!;
    opts.outcome.deployment = d;
    opts.outcome.attempts = i + 1;
    opts.outcome.fallback = i > 0;
    let sent = false;
    try {
      for await (const ev of d.connection.chat!.stream({ ...input, model: d.providerModelId, webSearch: input.webSearch && d.connection.supportsWebSearch })) {
        if (ev.type === 'text') sent = true;
        yield ev;
      }
      if (!input.signal.aborted) reportHealth(d.connection, true);
      return;
    } catch (e) {
      if (!(e instanceof AiProviderError)) throw e;
      if (e.code !== 'bad_request') reportHealth(d.connection, false, `${e.code}: ${e.message}`);
      const last = i === tries.length - 1;
      if (sent || last || input.signal.aborted || !RETRYABLE.has(e.code)) throw e;
      console.warn(`[ai] ${d.connection.id} failed (${e.code}); trying the next deployment.`);
    }
  }
}
