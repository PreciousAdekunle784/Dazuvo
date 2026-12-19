import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { getFileContent } from '@/server/gateway/files';

/** GET /v1/files/{id}/content: the file's bytes. See docs/API.md. */
export const GET = gateway(['images', 'audio', 'video'], getFileContent);

export const POST = methodNotAllowed('GET');
export const PUT = methodNotAllowed('GET');
export const PATCH = methodNotAllowed('GET');
export const DELETE = methodNotAllowed('GET');
