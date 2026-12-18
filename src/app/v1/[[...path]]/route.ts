import { randomUUID } from 'node:crypto';
import { errorResponse, errors } from '@/server/gateway/errors';

/**
 * Every other /v1 path and method answers with a structured JSON error rather
 * than an HTML page, so API clients can always parse the response.
 */
function notFound() {
  return errorResponse(errors.notFound('There is no such endpoint in DAZUVO’s API. See the API reference for the endpoints that exist.'), randomUUID());
}
export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
