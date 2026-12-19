import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { ApiError, errorBody, errorResponse, errors } from './errors';
import { authenticate, type ApiCaller } from './auth';
import type { Scope } from './keys';
import { checkWorkspaceQuota } from '@/server/ai/usage';

export type GatewayContext = { requestId: string; caller: ApiCaller; req: Request };

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

export function json(body: unknown, requestId: string, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, 'x-request-id': requestId, ...extra } });
}

/**
 * Wraps a public API handler: assigns a request ID, authenticates the API key
 * for the scope, applies the workspace's monthly limits to `metered` endpoints,
 * turns thrown ApiErrors into structured responses, and hides
 * unexpected errors behind a generic message (logged with the request ID).
 * No CORS headers are sent: API keys belong on servers, not in browsers.
 */
export function gateway(scope: Scope | readonly Scope[], handler: (ctx: GatewayContext) => Promise<Response>, opts: { metered?: boolean } = {}) {
  return async (req: Request): Promise<Response> => {
    const requestId = randomUUID();
    try {
      const caller = await authenticate(req, scope);
      // Endpoints that run a model count against the workspace's monthly limits, when it has any.
      if (opts.metered) {
        const quota = await checkWorkspaceQuota(caller.admin, caller.workspaceId);
        if (!quota.ok) throw errors.rateLimited(quota.message, quota.retryAfter, 'workspace_quota_exceeded');
      }
      const res = await handler({ requestId, caller, req });
      res.headers.set('x-request-id', requestId);
      return res;
    } catch (e) {
      if (e instanceof ApiError) return errorResponse(e, requestId);
      console.error(`[api] ${requestId} unhandled:`, e);
      return errorResponse(new ApiError(500, 'api_error', 'internal_error', 'Something went wrong on DAZUVO’s side. Try again; if it keeps happening, quote the request ID.'), requestId);
    }
  };
}

/** Reads and size-limits a JSON body. */
export async function readJson(req: Request, maxBytes = 2_000_000): Promise<{ raw: string; body: unknown }> {
  if (!(req.headers.get('content-type') ?? '').includes('application/json')) throw errors.invalid('Send the body as JSON (Content-Type: application/json).', undefined, 'unsupported_content_type');
  const raw = await req.text();
  if (Buffer.byteLength(raw) > maxBytes) throw new ApiError(413, 'invalid_request_error', 'body_too_large', `The request body is larger than ${Math.round(maxBytes / 1_000_000)} MB.`);
  try {
    return { raw, body: JSON.parse(raw) };
  } catch {
    throw errors.invalid('The request body isn’t valid JSON.', undefined, 'invalid_json');
  }
}

/**
 * Idempotency for POSTs that create work. A retry with the same
 * Idempotency-Key and the same body gets the stored response (marked with
 * Idempotent-Replayed: true) instead of running again. Keys last 24 hours.
 * Server errors aren't stored, so a retry after a failure runs again.
 */
export async function withIdempotency(ctx: GatewayContext, raw: string, run: () => Promise<{ status: number; body: unknown }>): Promise<Response> {
  const key = ctx.req.headers.get('idempotency-key');
  if (!key) {
    const r = await run();
    return json(r.body, ctx.requestId, r.status);
  }
  if (key.length > 255) throw errors.invalid('Idempotency-Key can be at most 255 characters.', 'Idempotency-Key');
  const { admin, keyId } = ctx.caller;
  const fingerprint = createHash('sha256').update(`${new URL(ctx.req.url).pathname}\n${raw}`).digest('hex');

  await admin.from('idempotency_keys').delete().eq('api_key_id', keyId).eq('key', key).lt('expires_at', new Date().toISOString());
  const { error: claimError } = await admin.from('idempotency_keys').insert({ api_key_id: keyId, key, fingerprint });
  if (claimError) {
    const { data: prior } = await admin.from('idempotency_keys').select('fingerprint, state, response_status, response_body').eq('api_key_id', keyId).eq('key', key).maybeSingle();
    if (!prior) throw new ApiError(409, 'idempotency_error', 'idempotency_conflict', 'Another request with this Idempotency-Key is being handled. Retry shortly.');
    if (prior.fingerprint !== fingerprint) throw new ApiError(422, 'idempotency_error', 'idempotency_key_reused', 'This Idempotency-Key was used with a different request. Use a new key for a new request.');
    if (prior.state === 'running') throw new ApiError(409, 'idempotency_error', 'idempotency_in_progress', 'The original request with this Idempotency-Key is still running. Retry shortly.');
    return json(prior.response_body, ctx.requestId, prior.response_status ?? 200, { 'Idempotent-Replayed': 'true' });
  }

  let result: { status: number; body: unknown };
  try {
    result = await run();
  } catch (e) {
    const err = e instanceof ApiError ? e : null;
    if (err && err.status < 500 && err.status !== 429) {
      // A definite client error is a final answer for this key.
      await admin
        .from('idempotency_keys')
        .update({ state: 'done', response_status: err.status, response_body: errorBody(err, ctx.requestId) as never })
        .eq('api_key_id', keyId)
        .eq('key', key);
    } else {
      await admin.from('idempotency_keys').delete().eq('api_key_id', keyId).eq('key', key);
    }
    throw e;
  }
  if (result.status >= 500) await admin.from('idempotency_keys').delete().eq('api_key_id', keyId).eq('key', key);
  else await admin.from('idempotency_keys').update({ state: 'done', response_status: result.status, response_body: result.body as never }).eq('api_key_id', keyId).eq('key', key);
  return json(result.body, ctx.requestId, result.status);
}
