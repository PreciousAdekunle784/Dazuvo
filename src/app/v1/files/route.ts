import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { createFile } from '@/server/gateway/files';

/** POST /v1/files: an upload link for an image or audio file. See docs/API.md. */
export const POST = gateway(['images', 'audio', 'video'], createFile);

export const GET = methodNotAllowed('POST');
export const PUT = methodNotAllowed('POST');
export const PATCH = methodNotAllowed('POST');
export const DELETE = methodNotAllowed('POST');
