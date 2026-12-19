import { type NextRequest } from 'next/server';
import { AiProviderError, recordAiEvent } from '@/server/ai/provider';
import { holdVoiceCredits, speechContext } from '@/server/ai/voice';
import { consume } from '@/server/security/rateLimit';

export const maxDuration = 60;

const MAX_CHARS = 1500;
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });

/**
 * Speaks a piece of DAZUVO's reply aloud with the configured text-to-speech
 * service, in one of the voices administrators have made available. Voice mode
 * sends replies sentence by sentence so speech starts while the reply is still
 * being written. Returns encoded audio; nothing is stored.
 */
export async function POST(req: NextRequest) {
  const ctx = await speechContext();
  if (ctx.error) return json(ctx.error.body, ctx.error.status);
  const { session, settings, connection, adapter, model } = ctx;
  if (!(await consume('speech', session.profile.id))) return json({ error: 'rate_limited', message: 'Too many spoken replies at once. Wait a minute.' }, 429);

  const body = (await req.json().catch(() => ({}))) as { text?: unknown; voice?: unknown };
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return json({ error: 'bad_request', message: 'Nothing to speak.' }, 400);
  if (text.length > MAX_CHARS) return json({ error: 'too_long', message: 'That passage is too long to speak at once.' }, 413);
  const voice = typeof body.voice === 'string' && settings.tts_voices.includes(body.voice) ? body.voice : settings.tts_voices[0]!;

  const hold = await holdVoiceCredits(ctx, 'speech', { characters: text.length });
  if ('error' in hold) return json(hold.error.body, hold.error.status);
  const log = { userId: session.profile.id, workspaceId: ctx.workspaceId, kind: 'speech' as const, provider: connection.id, model, ...hold };

  const started = Date.now();
  try {
    const { audio, mimeType } = await adapter.speak({ text, voice, model, signal: req.signal });
    await recordAiEvent({ ...log, status: 'ok', characters: text.length, latencyMs: Date.now() - started });
    return new Response(audio, { headers: { 'Content-Type': mimeType, 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    const message = e instanceof AiProviderError ? e.message : 'The reply couldn’t be spoken.';
    if (!(e instanceof AiProviderError)) console.error('[voice] speech failed:', e);
    await recordAiEvent({ ...log, status: req.signal.aborted ? 'stopped' : 'error', characters: text.length, latencyMs: Date.now() - started, error: message });
    return json({ error: 'speech_failed', message }, 502);
  }
}
