import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { videoGenerations } from '@/server/gateway/videos';

// The job's first step runs in the background after the response.
export const maxDuration = 300;

/** POST /v1/videos/generations: make a video, as a job. See docs/API.md. */
export const POST = gateway('video', videoGenerations, { metered: true });

export const GET = methodNotAllowed('POST');
export const PUT = methodNotAllowed('POST');
export const PATCH = methodNotAllowed('POST');
export const DELETE = methodNotAllowed('POST');
