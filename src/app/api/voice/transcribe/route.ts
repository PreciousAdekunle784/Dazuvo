import { type NextRequest } from 'next/server';
import { AiProviderError, recordAiEvent } from '@/server/ai/provider';
import { holdVoiceCredits, transcriptionContext } from '@/server/ai/voice';
import { sniffAudio } from '@/server/ai/audioFormat';
import { consume } from '@/server/security/rateLimit';

export const maxDuration = 120;

const MAX_BYTES = 25 * 1024 * 1024;
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });

/**
 * Turns a voice recording into text with the configured speech-to-text service.
 * The audio is held in memory for this request only: it is not saved anywhere
 * by DAZUVO. Returns {"text": "…"} for the person to review before sending.
 */
export async function POST(req: NextRequest) {
  const ctx = await transcriptionContext();
  if (ctx.error) return json(ctx.error.body, ctx.error.status);
  const { session, connection, adapter, model } = ctx;
  if (!(await consume('transcribe', session.profile.id))) return json({ error: 'rate_limited', message: 'You’re recording very often. Wait a minute, then try again.' }, 429);

  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > MAX_BYTES + 64 * 1024) return json({ error: 'too_large', message: 'Recordings can be up to 25 MB.' }, 413);
  const form = await req.formData().catch(() => null);
  const file = form?.get('audio');
  if (!(file instanceof File) || file.size === 0) return json({ error: 'bad_request', message: 'No audio was received.' }, 400);
  if (file.size > MAX_BYTES) return json({ error: 'too_large', message: 'Recordings can be up to 25 MB.' }, 413);
  const mimeType = (file.type || 'audio/webm').split(';')[0]!;
  if (!mimeType.startsWith('audio/') && mimeType !== 'video/webm') return json({ error: 'bad_request', message: 'That isn’t an audio recording.' }, 400);
  const audio = new Uint8Array(await file.arrayBuffer());
  // The length is read from the audio where its format says it; the browser's figure is only used when
  // it doesn't, and never below what the file's size implies (at most 256 kbit/s).
  const stated = Math.min(Math.max(Number(form?.get('durationMs') ?? 0) || 0, 0), 60 * 60 * 1000);
  const durationMs = Math.round(sniffAudio(audio)?.durationMs ?? Math.max(stated, (file.size / 32_000) * 1000));
  const ext = mimeType.split('/')[1]?.replace(/[^a-z0-9]/g, '') || 'webm';

  const hold = await holdVoiceCredits(ctx, 'transcription', { audioMs: durationMs });
  if ('error' in hold) return json(hold.error.body, hold.error.status);
  const log = { userId: session.profile.id, workspaceId: ctx.workspaceId, kind: 'transcription' as const, provider: connection.id, model, ...hold };

  const started = Date.now();
  try {
    const { text } = await adapter.transcribe({
      audio,
      mimeType,
      fileName: `recording.${ext}`,
      model,
      signal: req.signal,
    });
    await recordAiEvent({ ...log, status: 'ok', audioMs: durationMs, characters: text.length, latencyMs: Date.now() - started });
    return json({ text }, 200);
  } catch (e) {
    const message = e instanceof AiProviderError ? e.message : 'Transcription failed. Try again.';
    if (!(e instanceof AiProviderError)) console.error('[voice] transcription failed:', e);
    await recordAiEvent({ ...log, status: req.signal.aborted ? 'stopped' : 'error', audioMs: durationMs, latencyMs: Date.now() - started, error: message });
    return json({ error: 'transcription_failed', message }, 502);
  }
}
