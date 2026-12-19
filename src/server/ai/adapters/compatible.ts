import 'server-only';
import {
  AiProviderError,
  type AiAttachment,
  type ConnectionBase,
  type AiStreamEvent,
  type GeneratedImage,
  type ImageAdapter,
  type ImageRequest,
  type AiStreamInput,
  type ChatAdapter,
  type SpeechToTextAdapter,
  type TextToSpeechAdapter,
  type VideoAdapter,
  type VideoJobStatus,
} from '../types';
import { vllmProbe } from './vllm';
import { runpodProbe } from './runpod';

/**
 * Adapter for a model server that speaks the widely used OpenAI-style HTTP API:
 *   POST {base}/chat/completions      (streamed as server-sent events)
 *   POST {base}/audio/transcriptions  (multipart upload, returns {"text": …})
 *   POST {base}/audio/speech          (returns encoded audio)
 *   POST {base}/images/generations    (JSON; images returned as base64)
 *   POST {base}/images/edits          (multipart upload; images returned as base64)
 *   POST {base}/videos                (multipart; starts a video job)
 *   GET  {base}/videos/{id}           (the job's status)
 *   GET  {base}/videos/{id}/content   (the finished video)
 *   GET  {base}/models
 * Most self-hosted model servers (vLLM, llama.cpp, Ollama, LocalAI, TGI and
 * others) offer this API, which is how DAZUVO's own models connect. The key,
 * if the server needs one, is sent as a bearer token and never leaves the server.
 */
type Config = {
  baseUrl: string;
  apiKey?: string;
  /** Longest a chat request may take, in milliseconds. */
  timeoutMs?: number;
  /** Longest before the first text arrives; after that the request fails and can move to another deployment. */
  startTimeoutMs?: number;
};

const TEXT_TYPES = /^(text\/|application\/(json|csv|xml))/;

function headers(config: Config, json = true): HeadersInit {
  const h: Record<string, string> = {};
  if (json) h['Content-Type'] = 'application/json';
  if (config.apiKey) h.Authorization = `Bearer ${config.apiKey}`;
  return h;
}

/** Waits for whichever ends first: the caller's signal or a timeout. */
function withTimeout(signal: AbortSignal, ms: number) {
  return AbortSignal.any([signal, AbortSignal.timeout(ms)]);
}

async function failure(res: Response, what: string): Promise<AiProviderError> {
  let detail = '';
  try {
    // Some providers (Google's OpenAI-compatible endpoint) wrap the error in a list.
    const raw = (await res.json()) as unknown;
    const body = (Array.isArray(raw) ? raw[0] : raw) as { error?: { message?: string; status?: string } | string } | null;
    detail = typeof body?.error === 'string' ? body.error : [body?.error?.status, body?.error?.message].filter(Boolean).join(' ');
  } catch {
    // Not JSON.
  }
  if (detail) console.error(`[ai] model server ${what} ${res.status}: ${detail.slice(0, 300)}`);
  if (res.status === 401 || res.status === 403) return new AiProviderError('The model server refused DAZUVO’s credentials.', 'auth');
  if (res.status === 404) return new AiProviderError('The model server doesn’t offer this model.', 'not_found');
  if (res.status === 429) {
    // A used-up quota (a free plan's limit, say) won't clear in a moment, so it's named as such.
    if (/quota|resource_exhausted|exceeded/i.test(detail)) return new AiProviderError('This provider’s usage limit for DAZUVO’s key has been reached, such as a free plan’s per-minute or daily limit. Try again later, or choose another model.', 'rate_limited');
    return new AiProviderError('The model server is busy. Try again in a moment.', 'rate_limited');
  }
  if (res.status === 400 || res.status === 413 || res.status === 422) return new AiProviderError('The model server couldn’t handle this request.', 'bad_request');
  return new AiProviderError('The model server didn’t respond properly. Try again.', 'unavailable');
}

function network(e: unknown, signal: AbortSignal): never | void {
  if (signal.aborted) return;
  if (e instanceof AiProviderError) throw e;
  if (e instanceof DOMException && e.name === 'TimeoutError') throw new AiProviderError('The model server took too long to respond.', 'unavailable');
  console.error('[ai] model server unreachable:', e);
  throw new AiProviderError('DAZUVO couldn’t reach its model server.', 'unavailable');
}

function attachmentParts(files: AiAttachment[]) {
  return files.map((f) => {
    const b64 = Buffer.from(f.data).toString('base64');
    if (f.mimeType.startsWith('image/')) return { type: 'image_url', image_url: { url: `data:${f.mimeType};base64,${b64}` } };
    // vLLM's form for video input to vision-language models.
    if (f.mimeType.startsWith('video/')) return { type: 'video_url', video_url: { url: `data:${f.mimeType};base64,${b64}` } };
    if (TEXT_TYPES.test(f.mimeType)) return { type: 'text', text: `Attached file “${f.name}”:\n\n${new TextDecoder().decode(f.data).slice(0, 200_000)}` };
    return { type: 'file', file: { filename: f.name, file_data: `data:${f.mimeType};base64,${b64}` } };
  });
}

/** Parses a server-sent event stream into the JSON payloads of its `data:` lines. */
async function* sse(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncIterable<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      if (signal.aborted) return;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? '';
      for (const ev of events) {
        const data = ev
          .split(/\r?\n/)
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .join('\n');
        if (!data) continue;
        if (data === '[DONE]') return;
        try {
          yield JSON.parse(data);
        } catch {
          // Ignore keep-alive or malformed lines.
        }
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

type ChunkShape = {
  // reasoning_content (vLLM's reasoning parsers, DeepSeek-style) or reasoning: the model is thinking before it writes.
  choices?: { delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { message?: string };
};

export function compatibleChat(config: Config): ChatAdapter {
  return {
    async *stream(input: AiStreamInput): AsyncIterable<AiStreamEvent> {
      const messages: unknown[] = [{ role: 'system', content: input.system }];
      input.messages.forEach((m, i) => {
        const isLast = i === input.messages.length - 1;
        const files = [...(m.attachments ?? []), ...(isLast && m.role === 'user' ? (input.attachments ?? []) : [])];
        if (files.length && m.role === 'user') {
          messages.push({ role: 'user', content: [{ type: 'text', text: m.content }, ...attachmentParts(files)] });
        } else messages.push({ role: m.role, content: m.content });
      });
      // Until the model starts (text, or the reasoning it streams first), a stalled server can be
      // abandoned for another deployment; not when it's the last one left, which is waited for.
      const start = new AbortController();
      const startTimer = input.lastChance ? undefined : setTimeout(() => start.abort(), config.startTimeoutMs ?? config.timeoutMs ?? 60_000);
      // The request time limit is how long DAZUVO waits without hearing anything: a reply that keeps
      // streaming (or a model that keeps streaming its reasoning) isn't cut off for being long.
      const limitMs = config.timeoutMs ?? 60_000;
      const idle = new AbortController();
      let idleTimer = setTimeout(() => idle.abort(), limitMs);
      const progress = () => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => idle.abort(), limitMs);
      };
      const stalled = () => start.signal.aborted && !input.signal.aborted;
      const quiet = () => idle.signal.aborted && !input.signal.aborted;
      let answered = false;
      // Before the server answers at all, it isn't responding; after, it's only slow.
      const stallError = () => new AiProviderError('The model server didn’t start replying in time.', 'unavailable', answered);
      const quietError = () => new AiProviderError('The model server stopped sending the reply partway through.', 'unavailable', answered);
      const done = () => {
        clearTimeout(startTimer);
        clearTimeout(idleTimer);
      };
      let res: Response;
      try {
        res = await fetch(`${config.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: headers(config),
          body: JSON.stringify({
            model: input.model,
            messages,
            stream: true,
            stream_options: { include_usage: true },
            ...(input.options?.temperature !== undefined && { temperature: input.options.temperature }),
            ...(input.options?.topP !== undefined && { top_p: input.options.topP }),
            ...(input.options?.maxTokens !== undefined && { max_tokens: input.options.maxTokens }),
            ...(input.options?.stop?.length && { stop: input.options.stop }),
          }),
          signal: AbortSignal.any([input.signal, idle.signal, start.signal]),
        });
      } catch (e) {
        done();
        if (stalled()) throw stallError();
        if (quiet()) throw new AiProviderError('The model server took too long to respond.', 'unavailable');
        network(e, input.signal);
        return;
      }
      answered = true;
      progress();
      if (!res.ok || !res.body) {
        done();
        throw await failure(res, 'chat');
      }
      try {
        // Aborting either signal also ends the body read, since the fetch was made with them.
        for await (const raw of sse(res.body, input.signal)) {
          if (stalled()) throw stallError();
          progress();
          const chunk = raw as ChunkShape;
          if (chunk.error) throw new AiProviderError('The model server stopped with an error.', 'failed');
          const delta = chunk.choices?.[0]?.delta;
          if (delta?.reasoning_content || delta?.reasoning) clearTimeout(startTimer);
          const text = delta?.content;
          if (text) {
            clearTimeout(startTimer);
            yield { type: 'text', text };
          }
          if (chunk.usage) yield { type: 'usage', inputTokens: chunk.usage.prompt_tokens, outputTokens: chunk.usage.completion_tokens };
        }
        if (stalled()) throw stallError();
        if (quiet()) throw quietError();
      } catch (e) {
        if (stalled()) throw stallError();
        if (quiet()) throw quietError();
        network(e, input.signal);
      } finally {
        done();
      }
    },
  };
}

export function compatibleTranscription(config: Config): SpeechToTextAdapter {
  return {
    async transcribe({ audio, mimeType, fileName, model, language, signal }) {
      const form = new FormData();
      form.append('file', new Blob([audio as BlobPart], { type: mimeType }), fileName);
      form.append('model', model);
      form.append('response_format', 'json');
      if (language) form.append('language', language);
      let res: Response;
      try {
        res = await fetch(`${config.baseUrl}/audio/transcriptions`, { method: 'POST', headers: headers(config, false), body: form, signal: withTimeout(signal, 120_000) });
      } catch (e) {
        network(e, signal);
        throw new AiProviderError('Transcription was cancelled.', 'failed');
      }
      if (!res.ok) throw await failure(res, 'transcription');
      const body = (await res.json().catch(() => ({}))) as { text?: unknown; duration?: unknown };
      if (typeof body.text !== 'string') throw new AiProviderError('The model server returned no transcript.', 'failed');
      return { text: body.text.trim(), durationMs: typeof body.duration === 'number' ? Math.round(body.duration * 1000) : undefined };
    },
  };
}

export function compatibleSpeech(config: Config): TextToSpeechAdapter {
  return {
    async speak({ text, voice, model, format, signal }) {
      let res: Response;
      try {
        res = await fetch(`${config.baseUrl}/audio/speech`, {
          method: 'POST',
          headers: headers(config),
          body: JSON.stringify({ model, input: text, voice, response_format: format ?? 'mp3' }),
          signal: withTimeout(signal, 60_000),
        });
      } catch (e) {
        network(e, signal);
        throw new AiProviderError('Speech was cancelled.', 'failed');
      }
      if (!res.ok || !res.body) throw await failure(res, 'speech');
      return { audio: res.body, mimeType: res.headers.get('content-type')?.split(';')[0] || 'audio/mpeg' };
    },
  };
}

/**
 * Images are asked for as base64 (`response_format: "b64_json"`). A server that
 * answers with links instead is treated as failing: DAZUVO doesn't fetch
 * addresses a model server hands back, so a server can't make it request
 * internal URLs.
 */
async function imagesFrom(res: Response): Promise<GeneratedImage[]> {
  if (!res.ok) throw await failure(res, 'images');
  const body = (await res.json().catch(() => ({}))) as { data?: { b64_json?: unknown }[] };
  const images = (body.data ?? []).map((d) => d.b64_json).filter((x): x is string => typeof x === 'string' && x.length > 0);
  if (!images.length) throw new AiProviderError('The model server returned no image data.', 'failed');
  return images.map((b64) => ({ data: new Uint8Array(Buffer.from(b64, 'base64')) }));
}

export function compatibleImages(config: Config): ImageAdapter {
  const timeout = config.timeoutMs ?? 120_000;
  const call = async (path: string, init: RequestInit, signal: AbortSignal) => {
    let res: Response;
    try {
      res = await fetch(`${config.baseUrl}${path}`, { ...init, signal: withTimeout(signal, timeout) });
    } catch (e) {
      network(e, signal);
      throw new AiProviderError('The image request was cancelled.', 'failed');
    }
    return imagesFrom(res);
  };
  return {
    generate(input: ImageRequest) {
      return call(
        '/images/generations',
        {
          method: 'POST',
          headers: headers(config),
          body: JSON.stringify({ model: input.model, prompt: input.prompt, n: input.n, ...(input.size && { size: input.size }), response_format: 'b64_json' }),
        },
        input.signal,
      );
    },
    edit(input) {
      const form = new FormData();
      form.append('model', input.model);
      form.append('prompt', input.prompt);
      form.append('n', String(input.n));
      if (input.size) form.append('size', input.size);
      form.append('response_format', 'b64_json');
      form.append('image', new Blob([input.image.data as BlobPart], { type: input.image.mimeType }), input.image.name);
      if (input.mask) form.append('mask', new Blob([input.mask.data as BlobPart], { type: input.mask.mimeType }), input.mask.name);
      return call('/images/edits', { method: 'POST', headers: headers(config, false), body: form }, input.signal);
    },
  };
}

/** A server's job ID goes into a URL path, so only plain IDs are accepted. */
const JOB_ID = /^[A-Za-z0-9_.:-]{1,200}$/;

const VIDEO_STATUS: Record<string, VideoJobStatus['status']> = {
  queued: 'queued',
  pending: 'queued',
  in_progress: 'running',
  processing: 'running',
  running: 'running',
  completed: 'succeeded',
  succeeded: 'succeeded',
  failed: 'failed',
  cancelled: 'failed',
  canceled: 'failed',
  expired: 'failed',
};

/**
 * Video jobs on the OpenAI-style video API. The finished video is read from
 * the server's own content endpoint; a link a server puts in its answer is
 * never followed.
 */
export function compatibleVideo(config: Config): VideoAdapter {
  const call = async (path: string, init: RequestInit, signal: AbortSignal, ms = 30_000) => {
    try {
      return await fetch(`${config.baseUrl}${path}`, { ...init, signal: withTimeout(signal, ms) });
    } catch (e) {
      network(e, signal);
      throw new AiProviderError('The video request was cancelled.', 'failed');
    }
  };
  const idPath = (id: string) => {
    if (!JOB_ID.test(id)) throw new AiProviderError('The model server returned an unusable job ID.', 'failed');
    return `/videos/${encodeURIComponent(id)}`;
  };
  return {
    async submit(input) {
      const form = new FormData();
      form.append('model', input.model);
      form.append('prompt', input.prompt);
      if (input.seconds !== undefined) form.append('seconds', String(input.seconds));
      if (input.size) form.append('size', input.size);
      if (input.image) form.append('input_reference', new Blob([input.image.data as BlobPart], { type: input.image.mimeType }), input.image.name);
      const res = await call('/videos', { method: 'POST', headers: headers(config, false), body: form }, input.signal, 60_000);
      if (!res.ok) throw await failure(res, 'videos');
      const body = (await res.json().catch(() => ({}))) as { id?: unknown };
      if (typeof body.id !== 'string' || !JOB_ID.test(body.id)) throw new AiProviderError('The model server didn’t return a job ID.', 'failed');
      return { id: body.id };
    },
    async status(id, signal) {
      const res = await call(idPath(id), { headers: headers(config, false) }, signal);
      if (!res.ok) throw await failure(res, 'videos');
      const body = (await res.json().catch(() => ({}))) as { status?: unknown; progress?: unknown; error?: { message?: unknown } | null };
      const status = typeof body.status === 'string' ? VIDEO_STATUS[body.status] : undefined;
      if (!status) throw new AiProviderError('The model server reported a job status DAZUVO doesn’t know.', 'failed');
      const progress = typeof body.progress === 'number' && Number.isFinite(body.progress) ? Math.min(Math.max(Math.round(body.progress), 0), 100) : undefined;
      const detail = typeof body.error?.message === 'string' ? body.error.message.slice(0, 300) : undefined;
      if (status === 'failed' && detail) console.error(`[ai] video job ${id} failed on the model server: ${detail}`);
      return { status, ...(progress !== undefined && { progress }), ...(detail && { error: detail }) };
    },
    async content(id, signal) {
      const res = await call(`${idPath(id)}/content`, { headers: headers(config, false) }, signal, 120_000);
      if (!res.ok || !res.body) throw await failure(res, 'videos');
      return { data: res.body, mimeType: res.headers.get('content-type')?.split(';')[0]?.trim() || 'application/octet-stream' };
    },
    async cancel(id, signal) {
      const res = await call(idPath(id), { method: 'DELETE', headers: headers(config, false) }, signal, 10_000);
      await res.body?.cancel().catch(() => {});
    },
  };
}

export function compatibleConnection(id: string, label: string, config: Config | null, opts: { vllm?: boolean; runpod?: boolean } = {}): ConnectionBase {
  // vLLM (on its own or as RunPod's worker) serves language and vision-language models, not image or video generation.
  const llm = opts.vllm || opts.runpod;
  const offers: ConnectionBase['offers'] = opts.runpod ? ['chat'] : opts.vllm ? ['chat', 'stt', 'tts'] : ['chat', 'stt', 'tts', 'images', 'video'];
  if (!config) return { id, label, configured: false, supportsWebSearch: false, isTest: false, offers };
  return {
    id,
    label,
    configured: true,
    supportsWebSearch: false,
    isTest: false,
    offers,
    chat: compatibleChat(config),
    ...(!opts.runpod && { stt: compatibleTranscription(config), tts: compatibleSpeech(config) }),
    ...(!llm && { images: compatibleImages(config), video: compatibleVideo(config) }),
    ...(opts.vllm && { probe: vllmProbe(config) }),
    // RunPod: load from the endpoint's /health; never /models, which would start a worker.
    ...(opts.runpod ? { probe: runpodProbe(config) } : { listModels }),
  };

  async function listModels(signal: AbortSignal) {
    const cfg = config!;
    let res: Response;
    try {
      res = await fetch(`${cfg.baseUrl}/models`, { headers: headers(cfg, false), signal: withTimeout(signal, 15_000) });
    } catch (e) {
      network(e, signal);
      return [];
    }
    if (!res.ok) throw await failure(res, 'models');
    const body = (await res.json().catch(() => ({}))) as { data?: { id?: unknown }[] };
    return (body.data ?? []).map((m) => m.id).filter((x): x is string => typeof x === 'string');
  }
}
