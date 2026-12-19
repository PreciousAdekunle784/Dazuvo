import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { videoUnderstandings } from '@/server/gateway/videos';

// The job's first step runs in the background after the response.
export const maxDuration = 300;

/** POST /v1/videos/understandings: a model watches an uploaded video, as a job. See docs/API.md. */
export const POST = gateway('video', videoUnderstandings, { metered: true });

export const GET = methodNotAllowed('POST');
export const PUT = methodNotAllowed('POST');
export const PATCH = methodNotAllowed('POST');
export const DELETE = methodNotAllowed('POST');
