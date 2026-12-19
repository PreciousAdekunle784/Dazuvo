import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { chatCompletions } from '@/server/gateway/chat';

export const maxDuration = 300;

/** POST /v1/chat/completions: text generation, streamed or not. See docs/API.md. */
export const POST = gateway('chat', chatCompletions, { metered: true });

export const GET = methodNotAllowed('POST');
export const PUT = methodNotAllowed('POST');
export const PATCH = methodNotAllowed('POST');
export const DELETE = methodNotAllowed('POST');
