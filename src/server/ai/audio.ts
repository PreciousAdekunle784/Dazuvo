import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { audioCapabilitiesOf, deploymentsOf, enabledModels, loadRoutingContext, recordAiEvent, type AiEvent, type AudioCapabilities, type ModelRow } from './catalog';
import { sniffAudio, type AudioType } from './audioFormat';
import { keepFiles, MAX_FILE_BYTES, type KeptFile } from './media';
import { runOnDeployments, type Deployment, type Outcome } from './routing';
import { AiProviderError } from './types';

/**
 * Core audio path for the API: speech to text and text to speech on the audio
 * models in the registry, with the same routing, failover, concurrency limits
 * and request log as text and images.
 *
 * Audio a speech model returns is checked by its first bytes before any of it
 * is passed on, so a server answering with an error page or anything else
 * can't be relayed as audio. Nothing is stored unless the caller asks to keep it.
 */

type Client = SupabaseClient<Database>;
export type AudioTask = 'transcription' | 'speech';
export type AudioModel = { model: ModelRow; deployments: Deployment[]; failover: boolean; caps: AudioCapabilities };

/** Longest transcript passed on. */
const MAX_TRANSCRIPT_CHARS = 200_000;

/**
 * An enabled audio model for the task by its public ID, if the caller may use it.
 * `wrong_kind`: a text, image or other-direction audio model. `unavailable`: no
 * deployment can serve it now.
 */
export async function loadAudioModel(
  client: Client,
  slug: string,
  allowed: ReadonlySet<string> | null,
  task: AudioTask,
): Promise<{ ok: true; value: AudioModel } | { ok: false; reason: 'not_found' | 'wrong_kind' | 'unavailable'; model?: ModelRow }> {
  const [rows, ctx] = await Promise.all([enabledModels(client), loadRoutingContext()]);
  const model = rows.find((r) => r.slug === slug && (!allowed || allowed.has(r.id)));
  if (!model) return { ok: false, reason: 'not_found' };
  const caps = audioCapabilitiesOf(model);
  if (model.modality !== 'audio' || caps.task !== task) return { ok: false, reason: 'wrong_kind', model };
  const deployments = deploymentsOf(model, ctx);
  if (!deployments.length) return { ok: false, reason: 'unavailable', model };
  return { ok: true, value: { model, deployments, failover: ctx.failover, caps } };
}

export type AudioLog = Pick<AiEvent, 'userId' | 'requestId' | 'source' | 'apiKeyId' | 'endpoint' | 'requestedModel' | 'reservationId'> & { workspaceId: string; requestId: string };

/** Reads at least `min` bytes (or to the end) from a stream, and returns them with the reader to continue from. */
async function peek(stream: ReadableStream<Uint8Array>, min: number) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let done = false;
  while (size < min) {
    const r = await reader.read();
    if (r.done) {
      done = true;
      break;
    }
    chunks.push(r.value);
    size += r.value.byteLength;
  }
  const head = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    head.set(c, at);
    at += c.byteLength;
  }
  return { head, reader, done };
}

export type SpokenAudio = {
  mimeType: AudioType;
  /** The audio, checked at its start; it errors if the server sends more than 25 MB. */
  stream: ReadableStream<Uint8Array>;
  /** Resolves with the number of bytes once the stream has been read to the end. */
  finished: Promise<number>;
};

/**
 * One audio request. `transcribe` or `speak` runs it on the model's
 * deployments; `record` writes the request log; `outcome` says which
 * deployment answered.
 */
export function audioRun(admin: Client, m: AudioModel, log: AudioLog) {
  const outcome: Outcome = { deployment: m.deployments[0]!, attempts: 0, fallback: false };
  const started = Date.now();
  const kind: 'transcription' | 'speech' = m.caps.task === 'speech' ? 'speech' : 'transcription';
  let audioMs: number | undefined;
  let characters: number | undefined;

  return {
    outcome,
    async transcribe(input: { audio: Uint8Array; mimeType: AudioType; fileName: string; language?: string; signal: AbortSignal }) {
      const result = await runOnDeployments(m.deployments, input.signal, { failover: m.failover, outcome }, (d) =>
        d.connection.stt!.transcribe({ audio: input.audio, mimeType: input.mimeType, fileName: input.fileName, model: d.providerModelId, language: input.language, signal: input.signal }),
      );
      const text = result.text.slice(0, MAX_TRANSCRIPT_CHARS);
      audioMs = result.durationMs ?? sniffAudio(input.audio)?.durationMs ?? undefined;
      characters = text.length;
      return { text, durationMs: audioMs ?? null };
    },

    async speak(input: { text: string; voice: string; format: 'mp3' | 'wav'; signal: AbortSignal }): Promise<SpokenAudio> {
      characters = input.text.length;
      // The start of the audio is checked inside the deployment call, so a server that answers with something else counts as failing.
      const { head, reader, done, mimeType } = await runOnDeployments(m.deployments, input.signal, { failover: m.failover, outcome }, async (d) => {
        const res = await d.connection.tts!.speak({ text: input.text, voice: input.voice, model: d.providerModelId, format: input.format, signal: input.signal });
        const p = await peek(res.audio, 16);
        const info = sniffAudio(p.head);
        if (!info) {
          p.reader.cancel().catch(() => {});
          throw new AiProviderError('The model server returned something that isn’t audio.', 'failed');
        }
        return { ...p, mimeType: info.mimeType };
      });
      let total = head.byteLength;
      let settle!: (n: number) => void;
      let fail!: (e: unknown) => void;
      const finished = new Promise<number>((resolve, reject) => {
        settle = resolve;
        fail = reject;
      });
      finished.catch(() => {});
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          if (head.byteLength) c.enqueue(head);
          if (done) {
            c.close();
            settle(total);
          }
        },
        async pull(c) {
          try {
            const r = await reader.read();
            if (r.done) {
              c.close();
              return settle(total);
            }
            total += r.value.byteLength;
            if (total > MAX_FILE_BYTES) throw new AiProviderError('The model server sent more audio than DAZUVO accepts.', 'failed');
            c.enqueue(r.value);
          } catch (e) {
            reader.cancel().catch(() => {});
            c.error(e);
            fail(e);
          }
        },
        cancel() {
          reader.cancel().catch(() => {});
          fail(new DOMException('cancelled', 'AbortError'));
        },
      });
      return { mimeType, stream, finished };
    },

    /** Reads spoken audio to the end and keeps it as a private file. */
    async keep(audio: SpokenAudio): Promise<KeptFile> {
      const reader = audio.stream.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        chunks.push(r.value);
      }
      const data = new Uint8Array(chunks.reduce((s, c) => s + c.byteLength, 0));
      let at = 0;
      for (const c of chunks) {
        data.set(c, at);
        at += c.byteLength;
      }
      audioMs = sniffAudio(data)?.durationMs ?? undefined;
      const [kept] = await keepFiles(admin, { workspaceId: log.workspaceId, requestId: log.requestId, apiKeyId: log.apiKeyId, userId: log.userId, model: { id: m.model.id, slug: m.model.slug } }, [
        { kind: 'audio', purpose: 'speech', mimeType: audio.mimeType, data },
      ]);
      return kept!;
    },

    record(status: 'ok' | 'error' | 'stopped', extra: { httpStatus?: number; error?: string; errorCode?: string } = {}) {
      const d = outcome.deployment;
      return recordAiEvent({
        ...log,
        kind,
        provider: d.connection.id,
        model: d.providerModelId,
        modelRef: m.model.id,
        selection: 'chosen',
        status,
        audioMs,
        characters,
        latencyMs: Date.now() - started,
        routeId: d.routeId,
        providerKind: d.kind,
        deploymentFallback: outcome.fallback,
        attempts: Math.max(outcome.attempts, 1),
        ...extra,
      });
    },
  };
}
