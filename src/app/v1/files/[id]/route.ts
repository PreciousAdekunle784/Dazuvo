import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { getFile, removeFile } from '@/server/gateway/files';

/** GET /v1/files/{id} (a fresh link) and DELETE /v1/files/{id}. See docs/API.md. */
export const GET = gateway(['images', 'audio', 'video'], getFile);
export const DELETE = gateway(['images', 'audio', 'video'], removeFile);

export const POST = methodNotAllowed('GET, DELETE');
export const PUT = methodNotAllowed('GET, DELETE');
export const PATCH = methodNotAllowed('GET, DELETE');
