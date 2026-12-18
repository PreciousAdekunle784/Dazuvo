import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cronSecret } from '@/server/env';
import { consume } from '@/server/security/rateLimit';
import { loadConnections, pollProviders } from '@/server/ai/provider';

/**
 * Scheduled health and load poll: checks every configured, switched-on
 * provider (its model list, and for vLLM its /health and /metrics) and records
 * the readings routing uses. Called by a scheduler with
 * `Authorization: Bearer <DAZUVO_CRON_SECRET>`; see docs/SELF_HOSTING.md.
 * Never reads cookies, and answers with provider IDs and figures only.
 */
export const dynamic = 'force-dynamic';

const json = (status: number, body: unknown) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

function authorised(req: Request, secret: string) {
  const given = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1] ?? '';
  // Compare digests so the comparison takes the same time whatever the length.
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(secret).digest();
  return given.length > 0 && timingSafeEqual(a, b);
}

async function poll(req: Request) {
  const secret = cronSecret();
  if (!secret) return json(503, { error: { code: 'not_configured', message: 'DAZUVO_CRON_SECRET isn’t set on this server.' } });
  if (!authorised(req, secret)) {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!(await consume('apiAuth', ip))) return json(429, { error: { code: 'rate_limited', message: 'Too many failed attempts. Wait a minute.' } });
    return json(401, { error: { code: 'unauthorised', message: 'A valid Bearer secret is required.' } });
  }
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
