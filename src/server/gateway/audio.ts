import 'server-only';
import { featureRefusal, holdCredits, modelRefusal } from './plan';
import { z } from 'zod';
import { AiProviderError, recordAiEvent } from '@/server/ai/provider';
import { audioRun, loadAudioModel, type AudioLog, type AudioModel, type AudioTask } from '@/server/ai/audio';
import { AUDIO_EXTENSION, sniffAudio } from '@/server/ai/audioFormat';
import { signedFileUrl, useFile } from '@/server/ai/media';
import { ApiError, errors } from './errors';
import { json, readJson, type GatewayContext } from './handler';
import { AUTO_ID, providerFailure } from './chat';
import { mediaFailure, URL_SECONDS } from './files';

/** Largest request body: hosting refuses bodies much over 4 MB. Larger audio goes through POST /v1/files. */
export const MAX_AUDIO_UPLOAD = 4 * 1024 * 1024;
/** Longest text spoken in one request. */
export const MAX_SPEECH_CHARS = 4096;

function parseWith<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw errors.invalid(issue.message, issue.path.join('.') || undefined);
  }
  return parsed.data;
}

function baseLog(ctx: GatewayContext, endpoint: string, requestedModel: string): AudioLog {
  const { caller, requestId } = ctx;
  return { userId: caller.userId, workspaceId: caller.workspaceId, requestId, source: 'api', apiKeyId: caller.keyId, endpoint, requestedModel };
}

/** The named audio model for the task, or a recorded refusal. */
async function pickModel(ctx: GatewayContext, slug: string, task: AudioTask, log: AudioLog): Promise<AudioModel> {
  const kind = task === 'speech' ? 'speech' : 'transcription';
  const refuse = async (e: ApiError): Promise<never> => {
    await recordAiEvent({ ...log, kind, provider: 'none', model: slug, status: 'error', httpStatus: e.status, errorCode: e.code, error: e.message });
    throw e;
  };
  const what = task === 'speech' ? 'text-to-speech' : 'speech-to-text';
  if (slug === AUTO_ID) return refuse(errors.invalid(`DAZUVO Auto chooses chat models only. Name a ${what} model from GET /v1/models.`, 'model', 'unsupported_model'));
  const noFeature = featureRefusal(ctx.caller, 'audio');
  if (noFeature) return refuse(noFeature);
  const found = await loadAudioModel(ctx.caller.admin, slug, ctx.caller.models, task);
  if (found.ok || found.model) {
    const noModel = modelRefusal(ctx.caller, found.ok ? found.value.model : found.model!);
    if (noModel) return refuse(noModel);
  }
  if (found.ok) return found.value;
  if (found.reason === 'not_found') return refuse(errors.notFound(`There is no model “${slug}” available to this key. GET /v1/models lists the ones you can use.`, 'model_not_found'));
  if (found.reason === 'wrong_kind') return refuse(errors.invalid(`${found.model!.display_name} isn’t a ${what} model. Name one from GET /v1/models.`, 'model', 'unsupported_model'));
  return refuse(new ApiError(503, 'model_unavailable', 'model_unavailable', `${found.model!.display_name} isn’t available right now.`, { retryAfter: 30 }));
}

/** Holds the request's credits, or records and throws the refusal. */
async function hold(ctx: GatewayContext, log: AudioLog, kind: 'transcription' | 'speech', m: AudioModel, estimate: { audioMs?: number; characters?: number }): Promise<AudioLog> {
  const h = await holdCredits(ctx.caller, { modelId: m.model.id, kind, estimate, requestId: ctx.requestId });
  if (h.refusal) {
    await recordAiEvent({ ...log, kind, provider: 'none', model: log.requestedModel ?? '', status: 'error', httpStatus: h.refusal.status, errorCode: h.refusal.code, error: h.refusal.message });
    throw h.refusal;
  }
  return { ...log, reservationId: h.reservationId };
}

const served = (run: ReturnType<typeof audioRun>) => ({
  served_by: run.outcome.deployment.kind === 'external' ? 'external_provider' : 'dazuvo',
  deployment_fallback: run.outcome.fallback,
});

function failure(e: unknown, requestId: string): ApiError {
  if (e instanceof AiProviderError) return providerFailure(e);
  return mediaFailure(e, requestId);
}

// ─────────────────────────── POST /v1/audio/transcriptions ───────────────────────────

const transcriptionSchema = z
  .object({
    model: z.string().min(1, 'Name a speech-to-text model.').max(80),
    file_id: z.string().max(64).optional(),
    language: z
      .string()
      .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/, 'Give language as a code such as “en” or “pt-BR”.')
      .optional(),
    response_format: z.enum(['json', 'text'], 'response_format is “json” or “text”.').optional(),
  })
  .loose();

/** The request's fields and audio: multipart with a `file`, or JSON naming a `file_id`. */
async function readTranscription(ctx: GatewayContext): Promise<{ v: z.infer<typeof transcriptionSchema>; upload: Uint8Array | null }> {
  const type = (ctx.req.headers.get('content-type') ?? '').toLowerCase();
  if (type.startsWith('application/json')) return { v: parseWith(transcriptionSchema, (await readJson(ctx.req)).body), upload: null };
  if (!type.startsWith('multipart/form-data')) {
    throw errors.invalid('Send the audio as multipart/form-data (a “file” field), or JSON with a “file_id”.', undefined, 'unsupported_content_type');
  }
  const tooLarge = () =>
    new ApiError(413, 'invalid_request_error', 'body_too_large', 'The request body is larger than 4 MB. Upload larger audio with POST /v1/files and send its file_id.');
  if (Number(ctx.req.headers.get('content-length') ?? 0) > MAX_AUDIO_UPLOAD) throw tooLarge();
  const buf = await ctx.req.arrayBuffer();
  if (buf.byteLength > MAX_AUDIO_UPLOAD) throw tooLarge();
  let form: FormData;
  try {
    form = await new Response(buf, { headers: { 'content-type': ctx.req.headers.get('content-type')! } }).formData();
  } catch {
    throw errors.invalid('The form couldn’t be read. Send it as multipart/form-data.');
  }
  const fields = Object.fromEntries([...form.entries()].filter(([, val]) => typeof val === 'string'));
  const file = form.get('file');
  if (file !== null && typeof file === 'string') throw errors.invalid('Send file as a file.', 'file');
  return { v: parseWith(transcriptionSchema, fields), upload: file ? new Uint8Array(await file.arrayBuffer()) : null };
}

export async function audioTranscriptions(ctx: GatewayContext): Promise<Response> {
  const { v, upload } = await readTranscription(ctx);
  if (upload && v.file_id) throw errors.invalid('Send either file or file_id, not both.', 'file');
  let audio = upload;
  if (!audio && v.file_id) {
    try {
      audio = (await useFile(ctx.caller.admin, ctx.caller.workspaceId, v.file_id, 'audio')).bytes;
    } catch (e) {
      throw failure(e, ctx.requestId);
    }
  }
  if (!audio) throw errors.invalid('Send the audio as file (multipart), or the file_id of uploaded audio.', 'file');
  const info = sniffAudio(audio);
  if (!info) throw errors.invalid('The audio must be an MP3, WAV, OGG, WebM, FLAC or M4A file.', 'file', 'unsupported_audio');

  const log = baseLog(ctx, 'audio.transcriptions', v.model);
  const m = await pickModel(ctx, v.model, 'transcription', log);
  // The length is read from the file where its format says it; otherwise from its size (at most 256 kbit/s), and corrected when the model reports it.
  const run = audioRun(ctx.caller.admin, m, await hold(ctx, log, 'transcription', m, { audioMs: Math.round(info.durationMs ?? (audio.byteLength / 32_000) * 1000) }));
  let result: { text: string; durationMs: number | null };
  try {
    result = await run.transcribe({ audio, mimeType: info.mimeType, fileName: `audio.${AUDIO_EXTENSION[info.mimeType]}`, language: v.language, signal: ctx.req.signal });
  } catch (e) {
    const err = failure(e, ctx.requestId);
    await run.record('error', { httpStatus: err.status, error: err.message, errorCode: err.code });
    throw err;
  }
  await run.record('ok', { httpStatus: 200 });
  if (v.response_format === 'text') {
    return new Response(result.text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'x-request-id': ctx.requestId } });
  }
  return json(
    {
      text: result.text,
      language: v.language ?? null,
      duration_ms: result.durationMs,
      model: m.model.slug,
      dazuvo: { request_id: ctx.requestId, requested_model: v.model, ...served(run) },
    },
    ctx.requestId,
  );
}

// ─────────────────────────── POST /v1/audio/speech ───────────────────────────

const speechSchema = z
  .object({
    model: z.string().min(1, 'Name a text-to-speech model.').max(80),
    input: z.string().trim().min(1, 'Give the text to speak.').max(MAX_SPEECH_CHARS, `Text can be at most ${MAX_SPEECH_CHARS.toLocaleString('en-US')} characters.`),
    voice: z.string().max(60).optional(),
    format: z.enum(['mp3', 'wav'], 'format is “mp3” or “wav”.').optional(),
    // Also accepted under OpenAI's name for it.
    response_format: z.enum(['mp3', 'wav'], 'response_format is “mp3” or “wav”.').optional(),
    dazuvo: z.object({ keep: z.boolean().optional() }, 'Send dazuvo as an object.').strict().optional(),
  })
  .loose();

export async function audioSpeech(ctx: GatewayContext): Promise<Response> {
  const { body } = await readJson(ctx.req);
  const v = parseWith(speechSchema, body);
  const log = baseLog(ctx, 'audio.speech', v.model);
  const m = await pickModel(ctx, v.model, 'speech', log);
  const voices = m.caps.voices;
  if (!voices.length) throw new ApiError(503, 'model_unavailable', 'model_unavailable', `${m.model.display_name} has no voices set up yet.`, { retryAfter: 60 });
  const voice = v.voice ?? voices[0]!;
  if (!voices.includes(voice)) throw errors.invalid(`${m.model.display_name} speaks in these voices: ${voices.join(', ')}.`, 'voice', 'unsupported_voice');
  const format = v.format ?? v.response_format ?? 'mp3';
  const keep = v.dazuvo?.keep === true;

  const run = audioRun(ctx.caller.admin, m, await hold(ctx, log, 'speech', m, { characters: v.input.length }));
  const fail = async (e: unknown): Promise<never> => {
    const err = failure(e, ctx.requestId);
    await run.record('error', { httpStatus: err.status, error: err.message, errorCode: err.code });
    throw err;
  };
  let spoken;
  try {
    spoken = await run.speak({ text: v.input, voice, format, signal: ctx.req.signal });
  } catch (e) {
    return fail(e);
  }

  // Kept: the audio becomes a private file, and the response links to it.
  if (keep) {
    let file;
    let link;
    try {
      file = await run.keep(spoken);
      link = await signedFileUrl(ctx.caller.admin, file.path, URL_SECONDS);
    } catch (e) {
      return fail(e);
    }
    await run.record('ok', { httpStatus: 200 });
    return json(
      {
        id: file.id,
        object: 'file',
        kind: 'audio',
        purpose: 'speech',
        mime_type: file.mimeType,
        size_bytes: file.sizeBytes,
        url: link.url,
        expires_at: link.expiresAt,
        model: m.model.slug,
        voice,
        dazuvo: { request_id: ctx.requestId, requested_model: v.model, ...served(run) },
      },
      ctx.requestId,
    );
  }

  // Otherwise the audio is streamed as it arrives and not stored. The request is logged when the stream ends.
  spoken.finished.then(
    () => run.record('ok', { httpStatus: 200 }),
    (e) => {
      const stopped = ctx.req.signal.aborted || (e instanceof DOMException && e.name === 'AbortError');
      return run.record(stopped ? 'stopped' : 'error', { httpStatus: 200, error: stopped ? undefined : e instanceof Error ? e.message : 'Stream failed' });
    },
  );
  return new Response(spoken.stream, {
    headers: {
      'Content-Type': spoken.mimeType,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'x-request-id': ctx.requestId,
      'X-Dazuvo-Model': m.model.slug,
      'X-Dazuvo-Voice': voice,
      'X-Dazuvo-Served-By': served(run).served_by,
      'X-Dazuvo-Deployment-Fallback': String(run.outcome.fallback),
    },
  });
}
