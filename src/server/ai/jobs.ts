import 'server-only';
import { after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json, Tables } from '@/lib/database.types';
import { createAdminClient } from '@/server/supabase/admin';
import { deploymentsOf, loadRoutingContext, readsVideo, recordAiEvent, videoCapabilitiesOf, type ModelRow } from './catalog';
import { keepFiles, MAX_VIDEO_BYTES, useFile, FileError, type FileOrigin } from './media';
import { isUsable, runOnDeployments, type Deployment, type Outcome } from './routing';
import { DAZUVO_SYSTEM } from './text';
import { AiProviderError, type AiAttachment } from './types';
import { sniffVideo, VIDEO_EXTENSION } from './videoFormat';
import { EXTENSION, type ImageType } from './imageFormat';

/**
 * Asynchronous AI jobs: work too long for one request. The API creates a job
 * and answers at once; the job then moves forward in steps, each taken under a
 * lease (claim_ai_job) so two workers never run the same step, and a worker
 * that dies mid-step loses its lease and the step is retried.
 *
 *   video_generation     send to the model server → check on it → collect the video
 *   video_understanding  a chat model that watches video answers a prompt about it
 *
 * Steps run in a background task after the response that created the job, and
 * after each status read (GET /v1/jobs/{id}) when a step is due. A scheduled
 * sweeper (/api/internal/jobs/run) moves along jobs nobody is polling and picks
 * up ones whose worker died.
 *
 * Failures that may pass (the server is busy or down) are retried with growing
 * delays, up to the job's max_attempts; others fail the job at once. A job is
 * never overwritten once cancelled. Each finished job writes one request-log
 * row under the request ID that created it.
 */

type Client = SupabaseClient<Database>;
export type JobRow = Tables<'ai_jobs'>;
export type JobKind = 'video_generation' | 'video_understanding';
export type GenerationInput = { prompt: string; seconds?: number; size?: string; image_file_id?: string };
export type UnderstandingInput = { prompt: string; video_file_id: string; max_tokens?: number };

const ACTIVE = ['queued', 'running'];
/** How long a worker holds a job for one step. Longer than any step may take. */
const LEASE_S = 330;
/** Longest a job may run from when it was made. */
const DEADLINE_MS = 2 * 60 * 60 * 1000;
/** Finished jobs are deleted after this long (their kept files stay until deleted). */
const KEEP_FINISHED_DAYS = 30;
/** First wait after a failed step, doubled each time. Configurable so tests don't wait. */
const backoffMs = () => Number(process.env.DAZUVO_JOB_BACKOFF_MS) || 15_000;
/** Shortest wait between checks on a model server's job. */
const pollMs = () => Number(process.env.DAZUVO_JOB_POLL_MS) || 5_000;

const ENDPOINT: Record<JobKind, string> = { video_generation: 'videos.generations', video_understanding: 'videos.understandings' };
/** Server failures that may pass with time. */
const TRANSIENT = new Set<AiProviderError['code']>(['unavailable', 'rate_limited']);

const iso = (ms: number) => new Date(Date.now() + ms).toISOString();

/** Runs a task after the response is sent; outside a request (scripts), runs it now. */
function inBackground(task: () => Promise<unknown>) {
  const run = () => task().catch((e) => console.error('[jobs] background step failed:', e));
  try {
    after(run);
  } catch {
    void run();
  }
}

// ─────────────────────────── Creating and reading ───────────────────────────

export async function createJob(
  admin: Client,
  j: { workspaceId: string; apiKeyId: string | null; userId: string | null; requestId: string; kind: JobKind; model: ModelRow; requestedModel: string; input: GenerationInput | UnderstandingInput },
): Promise<JobRow> {
  const { data, error } = await admin
    .from('ai_jobs')
    .insert({
      workspace_id: j.workspaceId,
      api_key_id: j.apiKeyId,
      user_id: j.userId,
      request_id: j.requestId,
      kind: j.kind,
      model_id: j.model.id,
      model_slug: j.model.slug,
      requested_model: j.requestedModel.slice(0, 80),
      input: j.input as never,
    })
    .select('*')
    .single();
  if (error || !data) throw new Error(`job not created: ${error?.message}`);
  const id = data.id;
  inBackground(() => advanceJob(id));
  return data;
}

/** A job of this workspace, or null. Other workspaces' jobs are never returned. */
export async function workspaceJob(admin: Client, workspaceId: string, id: string): Promise<JobRow | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const { data } = await admin.from('ai_jobs').select('*').eq('id', id).eq('workspace_id', workspaceId).maybeSingle();
  return data;
}

/** When a read finds a step due and nobody working on it, takes the step in the background. */
export function nudgeJob(job: JobRow) {
  const due = ACTIVE.includes(job.status) && Date.parse(job.run_after) <= Date.now() && (!job.locked_until || Date.parse(job.locked_until) < Date.now());
  if (due) inBackground(() => advanceJob(job.id));
}

// ─────────────────────────── Running ───────────────────────────

/** Takes the next step of one job, if it is due and free. */
export async function advanceJob(id: string) {
  const admin = createAdminClient();
  if (!admin) return;
  const { data, error } = await admin.rpc('claim_ai_job', { p_job: id, p_lease_seconds: LEASE_S });
  if (error) return console.error('[jobs] claim failed:', error.message);
  const job = (data as JobRow[] | null)?.[0];
  if (job) await step(admin, job);
}

/** The sweeper: takes due steps of up to `limit` jobs, and clears out long-finished jobs. */
export async function sweepJobs(limit = 10): Promise<{ claimed: number; purged: number }> {
  const admin = createAdminClient();
  if (!admin) return { claimed: 0, purged: 0 };
  const { data, error } = await admin.rpc('claim_due_ai_jobs', { p_limit: limit, p_lease_seconds: LEASE_S });
  if (error) throw new Error(`claim failed: ${error.message}`);
  const jobs = (data as JobRow[] | null) ?? [];
  await Promise.all(jobs.map((j) => step(admin, j)));
  const { count } = await admin
    .from('ai_jobs')
    .delete({ count: 'exact' })
    .not('finished_at', 'is', null)
    .lt('finished_at', new Date(Date.now() - KEEP_FINISHED_DAYS * 86_400_000).toISOString());
  return { claimed: jobs.length, purged: count ?? 0 };
}

async function step(admin: Client, job: JobRow) {
  try {
    if (job.attempts >= job.max_attempts) {
      return await finish(admin, job, 'failed', { code: 'job_failed', message: 'DAZUVO couldn’t finish this job after several tries.', httpStatus: 503 });
    }
    if (Date.now() - Date.parse(job.created_at) > DEADLINE_MS) {
      return await finish(admin, job, 'failed', { code: 'timed_out', message: 'The job took longer than two hours, so DAZUVO stopped it.', httpStatus: 504 });
    }
    if (job.kind === 'video_generation') await stepGeneration(admin, job);
    else await stepUnderstanding(admin, job);
  } catch (e) {
    if (e instanceof FileError) return finish(admin, job, 'failed', { code: e.code, message: e.message, httpStatus: 400 });
    console.error(`[jobs] ${job.id} step failed:`, e);
    await retryLater(admin, job, 'internal_error', 'Something went wrong on DAZUVO’s side.');
  }
}

/** Ends the step: saves `patch` and frees the job until `delayMs` from now. Does nothing to a job that was cancelled meanwhile. */
async function release(admin: Client, job: JobRow, patch: Database['public']['Tables']['ai_jobs']['Update'], delayMs: number) {
  await admin
    .from('ai_jobs')
    .update({ ...patch, locked_until: null, run_after: iso(delayMs) })
    .eq('id', job.id)
    .in('status', ACTIVE);
}

/** A failed step: tried again after a growing wait, or the job fails once it has used its attempts. */
async function retryLater(admin: Client, job: JobRow, code: string, message: string, deployment?: Deployment) {
  const attempts = job.attempts + 1;
  if (attempts >= job.max_attempts) return finish(admin, { ...job, attempts }, 'failed', { code, message, httpStatus: 503, deployment });
  await release(admin, job, { attempts }, backoffMs() * 2 ** (attempts - 1));
}

type Ending = {
  code?: string;
  message?: string;
  httpStatus?: number;
  result?: Record<string, unknown>;
  deployment?: Deployment;
  fallback?: boolean;
  videoMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  costs?: { input: number | null; output: number | null };
};

/** Finishes the job (unless it was cancelled meanwhile) and writes its request-log row. */
async function finish(admin: Client, job: JobRow, status: 'succeeded' | 'failed', end: Ending) {
  const d = end.deployment;
  const { data } = await admin
    .from('ai_jobs')
    .update({
      status,
      finished_at: new Date().toISOString(),
      locked_until: null,
      attempts: Math.min(job.attempts, 20),
      result: (end.result ?? null) as Json,
      error_code: end.code?.slice(0, 60) ?? null,
      error: end.message?.slice(0, 500) ?? null,
      ...(status === 'succeeded' && { progress: 100 }),
      ...(d && { provider: d.connection.id, provider_model: d.providerModelId, provider_kind: d.kind, route_id: d.routeId, deployment_fallback: end.fallback ?? job.deployment_fallback }),
    })
    .eq('id', job.id)
    .in('status', ACTIVE)
    .select('*')
    .maybeSingle();
  if (data) await recordJob(data, status === 'succeeded' ? 'ok' : 'error', end);
}

/** The request-log row for a finished job, under the request ID that created it. */
export function recordJob(job: JobRow, status: 'ok' | 'error' | 'stopped', end: Ending = {}) {
  return recordAiEvent({
    userId: job.user_id,
    workspaceId: job.workspace_id,
    requestId: job.request_id,
    source: 'api',
    apiKeyId: job.api_key_id,
    endpoint: ENDPOINT[job.kind as JobKind],
    requestedModel: job.requested_model,
    kind: job.kind as JobKind,
    provider: job.provider ?? 'none',
    model: job.provider_model ?? job.model_slug,
    modelRef: job.model_id,
    selection: 'chosen',
    status,
    httpStatus: status === 'ok' ? 200 : end.httpStatus,
    errorCode: end.code,
    error: end.message,
    latencyMs: Date.now() - Date.parse(job.created_at),
    routeId: job.route_id,
    providerKind: (job.provider_kind as 'self_hosted' | 'external' | 'test' | null) ?? undefined,
    deploymentFallback: job.deployment_fallback,
    attempts: job.attempts + 1,
    videoMs: end.videoMs,
    inputTokens: end.inputTokens,
    outputTokens: end.outputTokens,
    costs: end.costs,
  });
}

async function modelOf(admin: Client, job: JobRow): Promise<ModelRow | null> {
  if (!job.model_id) return null;
  const { data } = await admin.from('ai_models').select('*').eq('id', job.model_id).maybeSingle();
  return data?.enabled ? data : null;
}

const unavailable = (job: JobRow) => ({ code: 'model_unavailable', message: `${job.model_slug} isn’t available any more.`, httpStatus: 503 });

/** A provider error as a job's code and message. Server details stay in the server log. */
function providerEnding(e: AiProviderError): { code: string; message: string; httpStatus: number } {
  const map: Record<AiProviderError['code'], [string, number]> = {
    unavailable: ['upstream_unavailable', 503],
    rate_limited: ['upstream_busy', 429],
    auth: ['upstream_error', 502],
    not_found: ['upstream_model_not_found', 502],
    bad_request: ['upstream_rejected', 422],
    failed: ['upstream_error', 502],
  };
  const [code, httpStatus] = map[e.code];
  return { code, message: e.message, httpStatus };
}

// ─────────────────────────── Video generation ───────────────────────────

/** Waits longer between checks as a job ages: a 30-second job is checked often, a 20-minute one less. */
function pollDelay(job: JobRow) {
  const age = Date.now() - Date.parse(job.created_at);
  return Math.min(60_000, Math.max(pollMs(), age / 10));
}

async function readAll(stream: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    size += r.value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      throw new AiProviderError('The model server sent a video larger than 50 MB.', 'failed');
    }
    chunks.push(r.value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

async function stepGeneration(admin: Client, job: JobRow) {
  const input = job.input as GenerationInput;
  const ctx = await loadRoutingContext();

  // First step: send it to a deployment that can make it.
  if (!job.provider_job_id) {
    const model = await modelOf(admin, job);
    if (!model || model.modality !== 'video' || videoCapabilitiesOf(model).task !== 'generation') return finish(admin, job, 'failed', unavailable(job));
    const deployments = deploymentsOf(model, ctx);
    if (!deployments.length) return retryLater(admin, job, 'model_unavailable', `${model.display_name} isn’t available right now.`);
    let image: AiAttachment | undefined;
    if (input.image_file_id) {
      const { file, bytes } = await useFile(admin, job.workspace_id, input.image_file_id, 'image');
      image = { name: `reference.${EXTENSION[file.mime_type as ImageType] ?? 'png'}`, mimeType: file.mime_type, data: bytes };
    }
    const outcome: Outcome = { deployment: deployments[0]!, attempts: 0, fallback: false };
    const signal = AbortSignal.timeout(90_000);
    try {
      const { id } = await runOnDeployments(deployments, signal, { failover: ctx.failover, outcome }, (d) =>
        d.connection.video!.submit({ model: d.providerModelId, prompt: input.prompt, seconds: input.seconds, size: input.size, image, signal }),
      );
      const d = outcome.deployment;
      await release(
        admin,
        job,
        { status: 'running', provider: d.connection.id, provider_model: d.providerModelId, provider_kind: d.kind, route_id: d.routeId, deployment_fallback: outcome.fallback, provider_job_id: id, progress: 0 },
        pollMs(),
      );
    } catch (e) {
      if (!(e instanceof AiProviderError)) throw e;
      const end = providerEnding(e);
      if (TRANSIENT.has(e.code)) return retryLater(admin, job, end.code, end.message, outcome.deployment);
      return finish(admin, job, 'failed', { ...end, deployment: outcome.deployment, fallback: outcome.fallback });
    }
    return;
  }

  // Later steps: check on the server's job, and collect the video when it's done.
  const connection = ctx.registry.get(job.provider ?? '');
  if (!isUsable(connection, 'video')) return retryLater(admin, job, 'upstream_unavailable', 'The model server making this video isn’t available.');
  let status;
  try {
    status = await connection.video!.status(job.provider_job_id, AbortSignal.timeout(30_000));
  } catch (e) {
    if (!(e instanceof AiProviderError)) throw e;
    if (e.code === 'not_found') return finish(admin, job, 'failed', { code: 'upstream_job_lost', message: 'The model server no longer has this video.', httpStatus: 502 });
    const end = providerEnding(e);
    return retryLater(admin, job, end.code, end.message);
  }
  if (status.status === 'queued' || status.status === 'running') {
    return release(admin, job, { status: 'running', progress: status.progress ?? job.progress }, pollDelay(job));
  }
  if (status.status === 'failed') {
    return finish(admin, job, 'failed', { code: 'generation_failed', message: 'The video model couldn’t make this video. Try a different prompt.', httpStatus: 422 });
  }

  let data: Uint8Array;
  try {
    const content = await connection.video!.content(job.provider_job_id, AbortSignal.timeout(150_000));
    data = await readAll(content.data, MAX_VIDEO_BYTES);
  } catch (e) {
    if (!(e instanceof AiProviderError)) throw e;
    const end = providerEnding(e);
    return retryLater(admin, job, end.code, end.message);
  }
  // Checked by its bytes: a server answering with an error page or anything else can't be kept as a video.
  const info = sniffVideo(data);
  if (!info) return finish(admin, job, 'failed', { code: 'invalid_output', message: 'The model server returned something that isn’t a video.', httpStatus: 502 });
  const origin: FileOrigin = { workspaceId: job.workspace_id, requestId: job.request_id, apiKeyId: job.api_key_id, userId: job.user_id, model: job.model_id ? { id: job.model_id, slug: job.model_slug } : null };
  const [kept] = await keepFiles(admin, origin, [{ kind: 'video', purpose: 'generated', mimeType: info.mimeType, data }]);
  const durationMs = info.durationMs ?? (input.seconds ? input.seconds * 1000 : null);
  await finish(admin, job, 'succeeded', {
    result: { file_id: kept!.id, mime_type: kept!.mimeType, size_bytes: kept!.sizeBytes, duration_ms: durationMs },
    videoMs: durationMs ?? undefined,
  });
}

// ─────────────────────────── Video understanding ───────────────────────────

const WATCH_SYSTEM = `${DAZUVO_SYSTEM}\n\nA video is attached. Answer from what the video actually shows and says; if something can't be seen or heard in it, say so.`;
/** Longest answer kept. */
const MAX_ANSWER_CHARS = 100_000;

async function stepUnderstanding(admin: Client, job: JobRow) {
  const input = job.input as UnderstandingInput;
  const model = await modelOf(admin, job);
  if (!model || !readsVideo(model)) return finish(admin, job, 'failed', unavailable(job));
  const ctx = await loadRoutingContext();
  const deployments = deploymentsOf(model, ctx);
  if (!deployments.length) return retryLater(admin, job, 'model_unavailable', `${model.display_name} isn’t available right now.`);

  const { file, bytes } = await useFile(admin, job.workspace_id, input.video_file_id, 'video');
  const info = sniffVideo(bytes);
  const mimeType = info?.mimeType ?? (file.mime_type as keyof typeof VIDEO_EXTENSION);
  const video: AiAttachment = { name: `video.${VIDEO_EXTENSION[mimeType] ?? 'mp4'}`, mimeType, data: bytes };

  await admin.from('ai_jobs').update({ status: 'running' }).eq('id', job.id).in('status', ACTIVE);
  const outcome: Outcome = { deployment: deployments[0]!, attempts: 0, fallback: false };
  const signal = AbortSignal.timeout(300_000);
  try {
    const { text, usage } = await runOnDeployments(deployments, signal, { failover: ctx.failover, outcome }, async (d) => {
      let text = '';
      let usage: { inputTokens?: number; outputTokens?: number } = {};
      for await (const ev of d.connection.chat!.stream({
        model: d.providerModelId,
        system: WATCH_SYSTEM,
        messages: [{ role: 'user', content: input.prompt }],
        attachments: [video],
        options: input.max_tokens ? { maxTokens: input.max_tokens } : undefined,
        signal,
      })) {
        if (ev.type === 'text') text += ev.text;
        else if (ev.type === 'usage') usage = { inputTokens: ev.inputTokens, outputTokens: ev.outputTokens };
      }
      if (!text.trim()) throw new AiProviderError('The model sent back an empty answer.', 'failed');
      return { text, usage };
    });
    await finish(admin, job, 'succeeded', {
      result: { text: text.slice(0, MAX_ANSWER_CHARS) },
      deployment: outcome.deployment,
      fallback: outcome.fallback,
      videoMs: info?.durationMs ?? undefined,
      ...usage,
      costs: { input: model.input_cost_per_mtok === null ? null : Number(model.input_cost_per_mtok), output: model.output_cost_per_mtok === null ? null : Number(model.output_cost_per_mtok) },
    });
  } catch (e) {
    if (!(e instanceof AiProviderError)) throw e;
    const end = providerEnding(e);
    if (TRANSIENT.has(e.code)) return retryLater(admin, job, end.code, end.message, outcome.deployment);
    return finish(admin, job, 'failed', { ...end, deployment: outcome.deployment, fallback: outcome.fallback });
  }
}

// ─────────────────────────── Cancelling ───────────────────────────

/** Cancels a job that hasn't finished. The model server is asked to stop too, best effort. Returns the job as it now is. */
export async function cancelJob(admin: Client, job: JobRow): Promise<JobRow> {
  const { data } = await admin
    .from('ai_jobs')
    .update({ status: 'cancelled', finished_at: new Date().toISOString(), locked_until: null, error_code: 'cancelled', error: 'Cancelled at the caller’s request.' })
    .eq('id', job.id)
    .in('status', ACTIVE)
    .select('*')
    .maybeSingle();
  if (!data) return (await admin.from('ai_jobs').select('*').eq('id', job.id).single()).data ?? job;
  await recordJob(data, 'stopped', { code: 'cancelled' });
  if (data.provider && data.provider_job_id) {
    const providerJob = data.provider_job_id;
    const provider = data.provider;
    inBackground(async () => {
      const connection = (await loadRoutingContext()).registry.get(provider);
      if (isUsable(connection, 'video')) await connection.video!.cancel(providerJob, AbortSignal.timeout(10_000)).catch(() => {});
    });
  }
  return data;
}
