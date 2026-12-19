import 'server-only';
import { featureRefusal, holdCredits, modelRefusal } from './plan';
import { chatEstimate, releaseCredits } from '@/server/billing/credits';
import type { Quantities } from '@/server/ai/pricing';
import { z } from 'zod';
import { deploymentsOf, enabledModels, loadRoutingContext, readsVideo, recordAiEvent, videoCapabilitiesOf, type ModelRow } from '@/server/ai/catalog';
import { cancelJob, createJob, nudgeJob, workspaceJob, type JobKind, type JobRow } from '@/server/ai/jobs';
import { readyFile, signedFileUrl, useFile, workspaceFile } from '@/server/ai/media';
import { ApiError, errors } from './errors';
import { json, readJson, withIdempotency, type GatewayContext } from './handler';
import { AUTO_ID } from './chat';
import { mediaFailure, requireFileScope, URL_SECONDS } from './files';

/**
 * Video work, as asynchronous jobs:
 *   POST /v1/videos/generations    a video model makes a video          → 202 job
 *   POST /v1/videos/understandings a chat model that watches video
 *                                  answers a prompt about an uploaded one → 202 job
 *   GET  /v1/jobs/{id}             where a job stands, and its result
 *   POST /v1/jobs/{id}/cancel      stops a job that hasn't finished
 * Jobs belong to the workspace of the key that made them; any other ID is
 * "not found". Results are private files reached through signed links that
 * expire, or text.
 */

const MAX_PROMPT = 4000;

function parseWith<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw errors.invalid(issue.message, issue.path.join('.') || undefined);
  }
  return parsed.data;
}

/** Records a request refused before a job was made, then throws it. */
async function refuse(ctx: GatewayContext, kind: JobKind, endpoint: string, model: string, e: ApiError): Promise<never> {
  const { caller, requestId } = ctx;
  await recordAiEvent({
    userId: caller.userId,
    workspaceId: caller.workspaceId,
    requestId,
    source: 'api',
    apiKeyId: caller.keyId,
    endpoint,
    requestedModel: model,
    kind,
    provider: 'none',
    model,
    status: 'error',
    httpStatus: e.status,
    errorCode: e.code,
    error: e.message,
  });
  throw e;
}

/** A job may run for two hours; its credits are held a little longer. */
const JOB_HOLD_SECONDS = 2 * 60 * 60 + 15 * 60;

/** Holds the job's credits, or records and throws the refusal. */
async function hold(ctx: GatewayContext, kind: JobKind, endpoint: string, slug: string, modelId: string, estimate: Quantities): Promise<string | null> {
  const h = await holdCredits(ctx.caller, { modelId, kind, estimate, requestId: ctx.requestId, ttlSeconds: JOB_HOLD_SECONDS });
  if (h.refusal) return refuse(ctx, kind, endpoint, slug, h.refusal);
  return h.reservationId;
}

/** The named, enabled model this key may use, if `fits` says it can do the job and a deployment can serve it now. */
async function pickModel(ctx: GatewayContext, slug: string, kind: JobKind, endpoint: string, fits: (m: ModelRow) => boolean, what: string): Promise<ModelRow> {
  const no = (e: ApiError) => refuse(ctx, kind, endpoint, slug, e);
  if (slug === AUTO_ID) return no(errors.invalid(`DAZUVO Auto chooses chat models only. Name ${what} from GET /v1/models.`, 'model', 'unsupported_model'));
  const noFeature = featureRefusal(ctx.caller, 'video');
  if (noFeature) return no(noFeature);
  const [rows, routing] = await Promise.all([enabledModels(ctx.caller.admin), loadRoutingContext()]);
  const allowed = ctx.caller.models;
  const model = rows.find((r) => r.slug === slug && (!allowed || allowed.has(r.id)));
  if (!model) return no(errors.notFound(`There is no model “${slug}” available to this key. GET /v1/models lists the ones you can use.`, 'model_not_found'));
  const noModel = modelRefusal(ctx.caller, model);
  if (noModel) return no(noModel);
  if (!fits(model)) return no(errors.invalid(`${model.display_name} isn’t ${what}. Name one from GET /v1/models.`, 'model', 'unsupported_model'));
  if (!deploymentsOf(model, routing).length) return no(new ApiError(503, 'model_unavailable', 'model_unavailable', `${model.display_name} isn’t available right now.`, { retryAfter: 30 }));
  return model;
}

/** The API's view of a job. A finished video comes with a fresh link that works for an hour. */
export async function describeJob(ctx: GatewayContext, job: JobRow) {
  const result = (job.result ?? null) as { file_id?: string; text?: string; duration_ms?: number | null } | null;
  let out: unknown = null;
  if (job.status === 'succeeded' && result) {
    if (result.file_id) {
      const file = await workspaceFile(ctx.caller.admin, job.workspace_id, result.file_id);
      if (file) {
        const link = await signedFileUrl(ctx.caller.admin, file.storage_path, URL_SECONDS).catch(() => null);
        out = {
          file: {
            id: file.id,
            object: 'file',
            kind: file.kind,
            mime_type: file.mime_type,
            size_bytes: file.size_bytes,
            duration_ms: result.duration_ms ?? null,
            url: link?.url ?? null,
            expires_at: link?.expiresAt ?? null,
          },
        };
      } else out = { file: null, note: 'The video was deleted.' };
    } else if (typeof result.text === 'string') out = { text: result.text };
  }
  const secs = (t: string | null) => (t ? Math.floor(Date.parse(t) / 1000) : null);
  return {
    id: job.id,
    object: 'job' as const,
    kind: job.kind,
    status: job.status,
    model: job.model_slug,
    progress: job.progress,
    result: out,
    error: job.error_code ? { code: job.error_code, message: job.error } : null,
    created: secs(job.created_at),
    updated: secs(job.updated_at),
    finished: secs(job.finished_at),
    dazuvo: {
      request_id: job.request_id,
      requested_model: job.requested_model,
      served_by: job.provider_kind ? (job.provider_kind === 'external' ? 'external_provider' : 'dazuvo') : null,
      deployment_fallback: job.deployment_fallback,
      attempts: job.attempts,
    },
  };
}

// ─────────────────────────── POST /v1/videos/generations ───────────────────────────

const generationSchema = z
  .object({
    model: z.string().min(1, 'Name a video model.').max(80),
    prompt: z.string().trim().min(1, 'Describe the video in prompt.').max(MAX_PROMPT, `prompt can be at most ${MAX_PROMPT.toLocaleString('en-US')} characters.`),
    seconds: z.int('seconds is a whole number.').min(1).max(120).optional(),
    // Also accepted under the planned contract's name.
    duration_s: z.int('duration_s is a whole number.').min(1).max(120).optional(),
    size: z
      .string()
      .regex(/^\d{2,5}x\d{2,5}$/, 'Write size as WIDTHxHEIGHT, such as 1280x720.')
      .optional(),
    resolution: z
      .string()
      .regex(/^\d{2,5}x\d{2,5}$/, 'Write resolution as WIDTHxHEIGHT, such as 1280x720.')
      .optional(),
    image_file_id: z.string().max(64).optional(),
    image: z.string().max(64).optional(),
  })
  .loose();

export async function videoGenerations(ctx: GatewayContext): Promise<Response> {
  const { raw, body } = await readJson(ctx.req);
  const v = parseWith(generationSchema, body);
  return withIdempotency(ctx, raw, async () => {
    const endpoint = 'videos.generations';
    const kind = 'video_generation';
    const model = await pickModel(ctx, v.model, kind, endpoint, (m) => m.modality === 'video' && videoCapabilitiesOf(m).task === 'generation', 'a video model');
    const caps = videoCapabilitiesOf(model);
    const no = (e: ApiError) => refuse(ctx, kind, endpoint, v.model, e);

    const seconds = v.seconds ?? v.duration_s ?? caps.durations[0];
    if (seconds !== undefined && caps.durations.length && !caps.durations.includes(seconds)) {
      await no(errors.invalid(`${model.display_name} makes videos of ${caps.durations.join(', ')} seconds.`, 'seconds', 'unsupported_duration'));
    }
    const size = v.size ?? v.resolution ?? caps.sizes[0];
    if (size !== undefined && caps.sizes.length && !caps.sizes.includes(size)) {
      await no(errors.invalid(`${model.display_name} makes these sizes: ${caps.sizes.join(', ')}.`, 'size', 'unsupported_size'));
    }
    const imageId = v.image_file_id ?? v.image;
    if (imageId) {
      if (!caps.fromImage) await no(errors.invalid(`${model.display_name} doesn’t start from an image. Leave out image_file_id.`, 'image_file_id', 'unsupported_input'));
      // Image files are reached with the Images permission, as everywhere else.
      try {
        requireFileScope(ctx, 'image');
      } catch (e) {
        await no(e as ApiError);
      }
      // Checked now, so a bad file fails the request rather than the job.
      try {
        await useFile(ctx.caller.admin, ctx.caller.workspaceId, imageId, 'image');
      } catch (e) {
        await no(mediaFailure(e, ctx.requestId));
      }
    }

    // Credits for the length asked for (or the model's shortest), held for as long as a job may run.
    const reservationId = await hold(ctx, kind, endpoint, v.model, model.id, { videoMs: (seconds ?? caps.durations[0] ?? 10) * 1000 });
    let job;
    try {
      job = await createJob(ctx.caller.admin, {
        workspaceId: ctx.caller.workspaceId,
        apiKeyId: ctx.caller.keyId,
        userId: ctx.caller.userId,
        requestId: ctx.requestId,
        kind,
        model,
        requestedModel: v.model,
        input: { prompt: v.prompt, ...(seconds !== undefined && { seconds }), ...(size && { size }), ...(imageId && { image_file_id: imageId }) },
        reservationId,
      });
    } catch (e) {
      if (reservationId) await releaseCredits(ctx.caller.admin, reservationId);
      console.error(`[api] ${ctx.requestId} job not created:`, e);
      throw new ApiError(503, 'service_unavailable', 'queue_unavailable', 'The job couldn’t be queued. Retry shortly.', { retryAfter: 5 });
    }
    return { status: 202, body: await describeJob(ctx, job) };
  });
}

// ─────────────────────────── POST /v1/videos/understandings ───────────────────────────

const understandingSchema = z
  .object({
    model: z.string().min(1, 'Name a model that watches video.').max(80),
    file_id: z.string().min(1, 'Give the file_id of an uploaded video.').max(64),
    prompt: z.string().trim().min(1).max(MAX_PROMPT, `prompt can be at most ${MAX_PROMPT.toLocaleString('en-US')} characters.`).optional(),
    max_tokens: z.int('max_tokens is a whole number.').min(1).max(16_384).optional(),
  })
  .loose();

export async function videoUnderstandings(ctx: GatewayContext): Promise<Response> {
  const { raw, body } = await readJson(ctx.req);
  const v = parseWith(understandingSchema, body);
  return withIdempotency(ctx, raw, async () => {
    const endpoint = 'videos.understandings';
    const kind = 'video_understanding';
    const model = await pickModel(ctx, v.model, kind, endpoint, readsVideo, 'a model that watches video');
    const no = (e: ApiError) => refuse(ctx, kind, endpoint, v.model, e);

    const file = await workspaceFile(ctx.caller.admin, ctx.caller.workspaceId, v.file_id);
    if (!file) await no(errors.notFound('There is no file with that ID in this key’s workspace.', 'file_not_found'));
    if (file!.kind !== 'video') await no(errors.invalid('That file isn’t a video. Upload one with POST /v1/files (kind “video”).', 'file_id', 'wrong_file_kind'));
    // An upload is checked now, so a bad or missing file fails the request rather than the job.
    if (file!.status === 'pending') {
      try {
        await readyFile(ctx.caller.admin, file!);
      } catch (e) {
        await no(mediaFailure(e, ctx.requestId));
      }
    }

    const reservationId = await hold(ctx, kind, endpoint, v.model, model.id, chatEstimate(v.prompt?.length ?? 40, { maxTokens: v.max_tokens }));
    let job;
    try {
      job = await createJob(ctx.caller.admin, {
        workspaceId: ctx.caller.workspaceId,
        apiKeyId: ctx.caller.keyId,
        userId: ctx.caller.userId,
        requestId: ctx.requestId,
        kind,
        model,
        requestedModel: v.model,
        input: { prompt: v.prompt ?? 'Describe what happens in this video.', video_file_id: file!.id, ...(v.max_tokens && { max_tokens: v.max_tokens }) },
        reservationId,
      });
    } catch (e) {
      if (reservationId) await releaseCredits(ctx.caller.admin, reservationId);
      console.error(`[api] ${ctx.requestId} job not created:`, e);
      throw new ApiError(503, 'service_unavailable', 'queue_unavailable', 'The job couldn’t be queued. Retry shortly.', { retryAfter: 5 });
    }
    return { status: 202, body: await describeJob(ctx, job) };
  });
}

// ─────────────────────────── /v1/jobs/{id} ───────────────────────────

async function findJob(ctx: GatewayContext): Promise<JobRow> {
  const id = new URL(ctx.req.url).pathname.split('/')[3] ?? '';
  const job = await workspaceJob(ctx.caller.admin, ctx.caller.workspaceId, id);
  if (!job) throw errors.notFound('There is no job with that ID in this key’s workspace.', 'job_not_found');
  return job;
}

/** GET /v1/jobs/{id}. Reading a job also moves it along when a step is due. */
export async function getJob(ctx: GatewayContext): Promise<Response> {
  const job = await findJob(ctx);
  nudgeJob(job);
  return json(await describeJob(ctx, job), ctx.requestId);
}

/** POST /v1/jobs/{id}/cancel. A finished job is returned as it is. */
export async function cancelJobRequest(ctx: GatewayContext): Promise<Response> {
  const job = await findJob(ctx);
  const now = ['queued', 'running'].includes(job.status) ? await cancelJob(ctx.caller.admin, job) : job;
  return json(await describeJob(ctx, now), ctx.requestId);
}
