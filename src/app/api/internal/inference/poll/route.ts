import { cronJson as json, refuseUnlessScheduler } from '@/server/security/cron';
import { loadConnections, pollProviders } from '@/server/ai/provider';

/**
 * Scheduled health and load poll: checks every configured, switched-on
 * provider (its model list, and for vLLM its /health and /metrics) and records
 * the readings routing uses. Called by a scheduler with
 * `Authorization: Bearer <DAZUVO_CRON_SECRET>`; see docs/SELF_HOSTING.md.
 * Never reads cookies, and answers with provider IDs and figures only.
 */
export const dynamic = 'force-dynamic';

async function poll(req: Request) {
  const refused = await refuseUnlessScheduler(req);
  if (refused) return refused;
  const registry = await loadConnections({ fresh: true });
  const results = await pollProviders(registry.list());
  return json(200, {
    checked_at: new Date().toISOString(),
    providers: results.map(({ connection, result }) => ({
      id: connection.id,
      status: result.ok ? 'healthy' : 'down',
      ...(result.ok
        ? { latency_ms: result.latencyMs, running: result.load?.running ?? null, waiting: result.load?.waiting ?? null, kv_cache_usage: result.load?.kvCache ?? null }
        : { error: result.message }),
    })),
  });
}

export const GET = poll;
export const POST = poll;
