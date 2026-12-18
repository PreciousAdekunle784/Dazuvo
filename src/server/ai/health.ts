import 'server-only';
import { createAdminClient } from '@/server/supabase/admin';
import { AiProviderError, type AiConnection } from './types';

export type HealthCheck = { ok: true; latencyMs: number; models: string[] } | { ok: false; message: string };

/**
 * Checks a provider now: asks it which models it serves (GET /models), and
 * records the result, the time it took and the model list. The list is what
 * the provider reports; DAZUVO doesn't infer capabilities from it.
 */
export async function checkProvider(connection: AiConnection): Promise<HealthCheck> {
  if (!connection.configured) return { ok: false, message: connection.problem ?? 'This provider isn’t configured on the server.' };
  if (!connection.listModels) return { ok: false, message: 'This provider can’t list its models.' };
  const started = Date.now();
  let result: HealthCheck;
  try {
    const models = (await connection.listModels(AbortSignal.timeout(10_000))).slice(0, 500);
    result = { ok: true, latencyMs: Date.now() - started, models };
  } catch (e) {
    result = { ok: false, message: e instanceof AiProviderError ? e.message : 'The check failed.' };
  }
  const admin = createAdminClient();
  if (admin && connection.kind !== 'test') {
    const { error } = await admin.from('provider_health').upsert(
      result.ok
        ? { provider_id: connection.id, status: 'healthy', checked_at: new Date().toISOString(), source: 'check', latency_ms: result.latencyMs, error: null, models: result.models }
        : { provider_id: connection.id, status: 'down', checked_at: new Date().toISOString(), source: 'check', latency_ms: null, error: result.message.slice(0, 300) },
      { onConflict: 'provider_id' },
    );
    if (error) console.error('[ai] health record failed:', error.message);
  }
  return result;
}
