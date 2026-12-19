import 'server-only';

/**
 * Structured API errors. Every error body has the same shape:
 *   { "error": { "type", "code", "message", "request_id", "param"? } }
 * `type` is the broad class a client can branch on; `code` is specific.
 */
export type ApiErrorType =
  | 'invalid_request_error'
  | 'authentication_error'
  | 'permission_error'
  | 'not_found_error'
  | 'rate_limit_error'
  | 'idempotency_error'
  | 'model_unavailable'
  | 'upstream_error'
  | 'service_unavailable'
  | 'api_error';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly type: ApiErrorType,
    readonly code: string,
    message: string,
    readonly extra: { param?: string; retryAfter?: number; details?: Record<string, unknown> } = {},
  ) {
    super(message);
  }
}

export const errors = {
  invalid: (message: string, param?: string, code = 'invalid_request') => new ApiError(400, 'invalid_request_error', code, message, { param }),
  unauthenticated: (message = 'Provide an API key as “Authorization: Bearer dzv_…”.', code = 'missing_api_key') =>
    new ApiError(401, 'authentication_error', code, message),
  forbidden: (message: string, code = 'permission_denied') => new ApiError(403, 'permission_error', code, message),
  notFound: (message = 'There is no such endpoint.', code = 'not_found') => new ApiError(404, 'not_found_error', code, message),
  rateLimited: (message: string, retryAfter: number, code = 'rate_limited') => new ApiError(429, 'rate_limit_error', code, message, { retryAfter }),
  unavailable: (message: string, code = 'service_unavailable') => new ApiError(503, 'service_unavailable', code, message),
};

export function errorBody(e: ApiError, requestId: string) {
  return {
    error: { type: e.type, code: e.code, message: e.message, request_id: requestId, ...(e.extra.param && { param: e.extra.param }), ...(e.extra.details && { details: e.extra.details }) },
  };
}

export function errorResponse(e: ApiError, requestId: string): Response {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'x-request-id': requestId, 'Cache-Control': 'no-store' };
  if (e.extra.retryAfter) headers['Retry-After'] = String(e.extra.retryAfter);
  return new Response(JSON.stringify(errorBody(e, requestId)), { status: e.status, headers });
}

/** A JSON 405 for methods a /v1 endpoint doesn't accept, with the Allow header. */
export function methodNotAllowed(allow: string) {
  return () => {
    const res = errorResponse(new ApiError(405, 'invalid_request_error', 'method_not_allowed', `This endpoint accepts ${allow} only.`), crypto.randomUUID());
    res.headers.set('Allow', allow);
    return res;
  };
}
