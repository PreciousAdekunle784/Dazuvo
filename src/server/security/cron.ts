import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cronSecret } from '@/server/env';
import { consume } from './rateLimit';

const json = (status: number, body: unknown) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

function matches(req: Request, secret: string) {
  const given = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1] ?? '';
  // Compare digests so the comparison takes the same time whatever the length.
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(secret).digest();
  return given.length > 0 && timingSafeEqual(a, b);
}

/**
 * Guards a scheduled endpoint: it needs `Authorization: Bearer <DAZUVO_CRON_SECRET>`.
 * Returns the response to send when the caller isn't the scheduler, or null to go on.
 * Failed attempts are rate-limited per address.
 */
export async function refuseUnlessScheduler(req: Request): Promise<Response | null> {
  const secret = cronSecret();
  if (!secret) return json(503, { error: { code: 'not_configured', message: 'DAZUVO_CRON_SECRET isn’t set on this server.' } });
  if (matches(req, secret)) return null;
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!(await consume('apiAuth', ip))) return json(429, { error: { code: 'rate_limited', message: 'Too many failed attempts. Wait a minute.' } });
  return json(401, { error: { code: 'unauthorised', message: 'A valid Bearer secret is required.' } });
}

export { json as cronJson };
