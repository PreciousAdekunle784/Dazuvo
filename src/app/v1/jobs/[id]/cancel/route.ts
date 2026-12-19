import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { cancelJobRequest } from '@/server/gateway/videos';

/** POST /v1/jobs/{id}/cancel: stops a job that hasn't finished. See docs/API.md. */
export const POST = gateway(['jobs', 'video'], cancelJobRequest);

export const GET = methodNotAllowed('POST');
export const PUT = methodNotAllowed('POST');
export const PATCH = methodNotAllowed('POST');
export const DELETE = methodNotAllowed('POST');
