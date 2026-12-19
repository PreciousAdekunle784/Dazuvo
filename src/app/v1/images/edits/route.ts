import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { imageEdits } from '@/server/gateway/images';

export const maxDuration = 300;

/** POST /v1/images/edits: changes an image as a prompt says. See docs/API.md. */
export const POST = gateway('images', imageEdits, { metered: true });

export const GET = methodNotAllowed('POST');
export const PUT = methodNotAllowed('POST');
export const PATCH = methodNotAllowed('POST');
export const DELETE = methodNotAllowed('POST');
