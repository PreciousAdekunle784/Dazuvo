import 'server-only';
import { createAdminClient } from '@/server/supabase/admin';
import { AiProviderError, type AiConnection, type ServerLoad } from './types';

export type HealthCheck =
  | { ok: true; latencyMs: number; models: string[] | null; load: Omit<ServerLoad, 'at'> | null; loadProblem?: string }
  | { ok: false; message: string };

/**
 * Checks a provider now and records the result.
 *
 * Every provider is asked which models it serves (GET /models): that shows it
 * is up, accepts DAZUVO's key and serves models, and gives the latency. A vLLM
 * server is also asked for /health and its Prometheus /metrics, for the load
 * figures routing uses. A RunPod Serverless endpoint is asked only for its
 * /health (jobs and workers): asking it for models would start a GPU worker,
 * so its models are null (not known) rather than an empty list. The model list and load are what the server reports;
 * DAZUVO doesn't infer capabilities from them.
 *
 * `source` says who asked: an administrator ('check') or the scheduled or
 * background poll ('poll').
 */
export async function checkProvider(connection: AiConnection, source: 'check' | 'poll' = 'check'): Promise<HealthCheck> {
  if (!connection.configured) return { ok: false, message: connection.problem ?? 'This provider isn’t configured on the server.' };
  if (!connection.listModels && !connection.probe) return { ok: false, message: 'This provider can’t be checked.' };
  const signal = AbortSignal.timeout(10_000);
  const started = Date.now();
  let result: HealthCheck;
  try {
    const [models, , load] = await Promise.all([
      connection.listModels
        ? connection.listModels(signal).then((m) => ({ list: m.slice(0, 500) as string[] | null, ms: Date.now() - started }))
        : connection.probe!.health(signal).then(() => ({ list: null, ms: Date.now() - started })),
      connection.listModels ? connection.probe?.health(signal) : undefined,
      connection.probe ? connection.probe.metrics(signal).then((l) => ({ l }), (e: unknown) => ({ e })) : null,
    ]);
    const reading = load && 'l' in load ? load.l : null;
    const loadProblem = load && 'e' in load ? (load.e instanceof AiProviderError ? load.e.message : 'Its metrics couldn’t be read.') : undefined;
    result = { ok: true, latencyMs: models.ms, models: models.list, load: reading, ...(loadProblem && { loadProblem }) };
  } catch (e) {
    result = { ok: false, message: e instanceof AiProviderError ? e.message : 'The check failed.' };
  }

  const now = new Date().toISOString();
  if (connection.kind !== 'test') {
    // Keep this instance's view current until the registry cache refreshes.
    connection.health = result.ok
      ? { status: 'healthy', checkedAt: now, source, latencyMs: result.latencyMs, error: null, models: result.models, load: result.load && { ...result.load, at: now } }
      : { status: 'down', checkedAt: now, source, latencyMs: null, error: result.message, models: connection.health?.models ?? null, load: null };
    const admin = createAdminClient();
    if (admin) {
      const load = result.ok && result.load ? result.load : null;
      const { error } = await admin.from('provider_health').upsert(
        result.ok
          ? {
              provider_id: connection.id,
              status: 'healthy',
              checked_at: now,
              source,
              latency_ms: result.latencyMs,
              error: null,
              models: result.models,
              running_requests: load?.running ?? null,
              waiting_requests: load?.waiting ?? null,
              kv_cache_usage: load?.kvCache ?? null,
              load_at: load ? now : null,
            }
          : {
              provider_id: connection.id,
              status: 'down',
              checked_at: now,
              source,
              latency_ms: null,
              error: result.message.slice(0, 300),
              running_requests: null,
              waiting_requests: null,
              kv_cache_usage: null,
              load_at: null,
            },
        { onConflict: 'provider_id' },
      );
      if (error) console.error('[ai] health record failed:', error.message);
    }
  }
  return result;
}

/** Checks every provider that's configured and switched on (the scheduled poll). */
export async function pollProviders(connections: AiConnection[]) {
  const due = connections.filter((c) => c.kind !== 'test' && c.configured && c.enabled && (c.listModels || c.probe));
  const results = await Promise.all(due.map(async (c) => ({ connection: c, result: await checkProvider(c, 'poll') })));
  return results;
}
