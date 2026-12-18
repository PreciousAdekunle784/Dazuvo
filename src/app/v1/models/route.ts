import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { listModels } from '@/server/gateway/chat';

/** GET /v1/models: the models this API key can use. See docs/API.md. */
export const GET = gateway('models:read', listModels);

export const POST = methodNotAllowed('GET');
export const PUT = methodNotAllowed('GET');
export const PATCH = methodNotAllowed('GET');
export const DELETE = methodNotAllowed('GET');
