import 'server-only';
import { after } from 'next/server';
import { createAdminClient } from '@/server/supabase/admin';
import { asStrategy, type Strategy } from '@/lib/routing';
import type { Registry } from './connections';
import { checkProvider } from './health';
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
 * the last minute goes last), then load (a self-hosted server that reported
 * queued requests or a nearly full KV cache at its last reading goes after
 * those that didn't), then the administrator's priority, then the latency
 * measured at the last health check.
 *
 * A self-hosted server can have a concurrency limit. A request takes one of its
 * slots before it is sent; when the server is full the request moves to the
 * model's next deployment without calling it, and if every deployment is full
 * it is refused as busy.
 *
 * If a deployment fails before it has sent any text, the next one is tried
 * (when failover is on), and the request log records which deployment answered
 * and how many were tried. The model never changes here: every deployment
 * serves the same registered model.
 */

export { STRATEGIES, STRATEGY_LABEL, asStrategy, type Strategy } from '@/lib/routing';

/** How long a provider that just failed is tried last. */
const COOL_DOWN_MS = 60_000;
/** At most this many deployments are tried for one request. */
export const MAX_ATTEMPTS = 3;
/** Load readings older than this aren't used for routing. */
const LOAD_FRESH_MS = 120_000;
/** A server whose reading is older than this is read again in the background after a request. */
const LOAD_REFRESH_MS = 60_000;
/** KV-cache use at or above this counts as saturated. */
const KV_SATURATED = 0.95;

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

/** What a deployment is used for: text replies, image generation and edits, speech to text, or text to speech. */
export type Service = 'chat' | 'images' | 'stt' | 'tts' | 'video';

/** Configured, switched on, approved if external, and able to provide the service (chat by default). */
export function isUsable(connection: AiConnection | null | undefined, service: Service = 'chat'): connection is AiConnection {
  return !!connection?.configured && connection.enabled && connection.authorised && !!connection[service];
}

function coolingDown(c: AiConnection) {
  return c.health?.status === 'down' && Date.now() - Date.parse(c.health.checkedAt) < COOL_DOWN_MS;
}

/** The server said at its last reading that it is queueing requests or nearly out of KV cache. */
export function saturated(c: AiConnection) {
  const load = c.health?.status === 'healthy' ? c.health.load : null;
  if (!load || Date.now() - Date.parse(load.at) > LOAD_FRESH_MS) return false;
  return (load.waiting ?? 0) > 0 || (load.kvCache ?? 0) >= KV_SATURATED;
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
  service: Service = 'chat',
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
    .filter((d): d is typeof d & { connection: AiConnection } => isUsable(d.connection, service))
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
        Number(saturated(a.connection)) - Number(saturated(b.connection)) ||
        a.priority - b.priority ||
        (a.connection.health?.latencyMs ?? Number.MAX_SAFE_INTEGER) - (b.connection.health?.latencyMs ?? Number.MAX_SAFE_INTEGER),
    )
    .map(({ g: _g, ...d }) => d);
}

// ─────────────────────────── Health from real requests ───────────────────────────

/**
 * Failures where the server answered: a request it couldn't handle, a model
 * name it doesn't serve, or a refusal because it's busy or the key's usage
 * limit is reached (a hosted provider's free plan, say). It isn't marked as
 * not responding for these.
 */
const SERVER_ANSWERED = new Set(['bad_request', 'not_found', 'rate_limited']);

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
  connection.health = {
    status,
    checkedAt: new Date().toISOString(),
    source: 'request',
    latencyMs: connection.health?.latencyMs ?? null,
    error: error ?? null,
    models: connection.health?.models ?? null,
    load: ok ? (connection.health?.load ?? null) : null,
  };
  schedule(async () => {
    const admin = createAdminClient();
    if (!admin) return;
    const { error: e } = await admin
      .from('provider_health')
      .upsert({ provider_id: connection.id, status, checked_at: new Date().toISOString(), source: 'request', error: error?.slice(0, 300) ?? null }, { onConflict: 'provider_id' });
    if (e) console.error('[ai] health record failed:', e.message);
  });
}

// ─────────────────────────── Load readings ───────────────────────────

// Per server instance: when each server was last sent for a background reading.
const refreshing = new Map<string, number>();

/** Reads vLLM servers again in the background when their last reading is old, so routing works without the scheduled poll. */
function refreshLoad(deployments: Deployment[]) {
  for (const { connection: c } of deployments) {
    if (!c.probe) continue;
    const last = c.health?.load?.at ?? c.health?.checkedAt;
    if (last && Date.now() - Date.parse(last) < LOAD_REFRESH_MS) continue;
    if (Date.now() - (refreshing.get(c.id) ?? 0) < LOAD_REFRESH_MS) continue;
    refreshing.set(c.id, Date.now());
    schedule(() => checkProvider(c, 'poll').catch(() => {}));
  }
}

// ─────────────────────────── Concurrency slots ───────────────────────────

/** No slot is needed: the server has no limit, or the limiter couldn't be reached. */
const NO_SLOT = 'none';

/**
 * Takes one of a server's concurrency slots. Returns null when the server is full.
 * The slot expires after the request's time limit, so a crashed request can't hold it.
 * If the database can't be reached the request goes ahead: the limit protects the
 * server, and refusing every request would be worse.
 */
async function takeSlot(c: AiConnection): Promise<string | null> {
  if (!c.server?.maxConcurrency) return NO_SLOT;
  const admin = createAdminClient();
  if (!admin) return NO_SLOT;
  const ttl = Math.min(3600, Math.ceil(c.timeoutMs / 1000) + 30);
  const { data, error } = await admin.rpc('acquire_inference_slot', { p_provider: c.id, p_ttl_seconds: ttl });
  if (error) {
    console.error('[ai] concurrency limiter unavailable:', error.message);
    return NO_SLOT;
  }
  return data ?? null;
}

async function releaseSlot(slot: string) {
  if (slot === NO_SLOT) return;
  const admin = createAdminClient();
  const { error } = (await admin?.rpc('release_inference_slot', { p_slot: slot })) ?? {};
  if (error) console.error('[ai] slot release failed (it expires by itself):', error.message);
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
 * Streams a chat reply from the first deployment that works.
 *
 * A deployment at its concurrency limit is passed over without being called.
 * A deployment that fails before sending text hands over to the next one when
 * failover is on, up to MAX_ATTEMPTS calls. Once text has been sent, a failure
 * ends the reply (switching servers mid-reply would repeat or contradict it).
 * `outcome` is updated as deployments are tried.
 */
export async function* streamChat(
  deployments: Deployment[],
  input: Omit<AiStreamInput, 'model'>,
  opts: { failover: boolean; outcome: Outcome },
): AsyncIterable<AiStreamEvent> {
  refreshLoad(deployments);
  let attempts = 0;
  let lastError: AiProviderError | null = null;
  for (let i = 0; i < deployments.length && attempts < MAX_ATTEMPTS; i++) {
    // Without failover, a failed deployment ends the request; a full one is still passed over.
    if (lastError && !opts.failover) break;
    const d = deployments[i]!;
    const slot = await takeSlot(d.connection);
    if (slot === null) {
      console.warn(`[ai] ${d.connection.id} is at its concurrency limit; trying the next deployment.`);
      continue;
    }
    attempts++;
    opts.outcome.deployment = d;
    opts.outcome.attempts = attempts;
    opts.outcome.fallback = i > 0;
    let sent = false;
    try {
      // The last deployment that could be tried isn't abandoned for starting slowly (a model that thinks first, say).
      const lastChance = !opts.failover || attempts >= MAX_ATTEMPTS || i === deployments.length - 1;
      for await (const ev of d.connection.chat!.stream({ ...input, model: d.providerModelId, webSearch: input.webSearch && d.connection.supportsWebSearch, lastChance })) {
        if (ev.type === 'text') sent = true;
        yield ev;
      }
      if (!input.signal.aborted) reportHealth(d.connection, true);
      return;
    } catch (e) {
      if (!(e instanceof AiProviderError)) throw e;
      // A server that answered but was slow is up: it isn't recorded as not responding.
      if (!SERVER_ANSWERED.has(e.code) && !e.slow) reportHealth(d.connection, false, `${e.code}: ${e.message}`);
      if (sent || input.signal.aborted || !RETRYABLE.has(e.code)) throw e;
      lastError = e;
      console.warn(`[ai] ${d.connection.id} failed (${e.code}); trying the next deployment.`);
    } finally {
      await releaseSlot(slot);
    }
  }
  if (lastError) throw lastError;
  throw new AiProviderError('Every server for this model is busy. Try again in a moment.', 'rate_limited');
}

/**
 * Runs a one-shot request (such as an image generation) on the first deployment
 * that works, with the same rules as streamChat: full servers are passed over,
 * and a failed deployment hands over to the next one when failover is on, up to
 * MAX_ATTEMPTS calls. A request the server rejected as invalid isn't retried.
 */
export async function runOnDeployments<T>(
  deployments: Deployment[],
  signal: AbortSignal,
  opts: { failover: boolean; outcome: Outcome },
  call: (d: Deployment) => Promise<T>,
): Promise<T> {
  refreshLoad(deployments);
  let attempts = 0;
  let lastError: AiProviderError | null = null;
  for (let i = 0; i < deployments.length && attempts < MAX_ATTEMPTS; i++) {
    if (lastError && !opts.failover) break;
    const d = deployments[i]!;
    const slot = await takeSlot(d.connection);
    if (slot === null) {
      console.warn(`[ai] ${d.connection.id} is at its concurrency limit; trying the next deployment.`);
      continue;
    }
    attempts++;
    opts.outcome.deployment = d;
    opts.outcome.attempts = attempts;
    opts.outcome.fallback = i > 0;
    try {
      const result = await call(d);
      reportHealth(d.connection, true);
      return result;
    } catch (e) {
      if (!(e instanceof AiProviderError)) throw e;
      if (!SERVER_ANSWERED.has(e.code)) reportHealth(d.connection, false, `${e.code}: ${e.message}`);
      if (signal.aborted || !RETRYABLE.has(e.code)) throw e;
      lastError = e;
      console.warn(`[ai] ${d.connection.id} failed (${e.code}); trying the next deployment.`);
    } finally {
      await releaseSlot(slot);
    }
  }
  if (lastError) throw lastError;
  throw new AiProviderError('Every server for this model is busy. Try again in a moment.', 'rate_limited');
}
