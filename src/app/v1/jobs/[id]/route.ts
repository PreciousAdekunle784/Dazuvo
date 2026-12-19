import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { getJob } from '@/server/gateway/videos';

// A due step runs in the background after the response.
export const maxDuration = 300;

/** GET /v1/jobs/{id}: where a job stands, and its result. See docs/API.md. */
export const GET = gateway(['jobs', 'video'], getJob);

export const POST = methodNotAllowed('GET');
export const PUT = methodNotAllowed('GET');
export const PATCH = methodNotAllowed('GET');
export const DELETE = methodNotAllowed('GET');
