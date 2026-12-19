import { gateway } from '@/server/gateway/handler';
import { methodNotAllowed } from '@/server/gateway/errors';
import { audioSpeech } from '@/server/gateway/audio';

export const maxDuration = 300;

/** POST /v1/audio/speech: text to speech. See docs/API.md. */
export const POST = gateway('audio', audioSpeech, { metered: true });

export const GET = methodNotAllowed('POST');
export const PUT = methodNotAllowed('POST');
export const PATCH = methodNotAllowed('POST');
export const DELETE = methodNotAllowed('POST');
