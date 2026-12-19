import 'server-only';
import { featureRefusal, holdCredits, modelRefusal } from './plan';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AiProviderError, recordAiEvent } from '@/server/ai/provider';
import { imageRun, loadImageModel, type ImageLog, type ImageModel, type StoredImage } from '@/server/ai/images';
import { signedFileUrl, useFile } from '@/server/ai/media';
import { EXTENSION, parseSize, sniffImage } from '@/server/ai/imageFormat';
import type { AiAttachment } from '@/server/ai/types';
import { ApiError, errors } from './errors';
import { readJson, withIdempotency, type GatewayContext } from './handler';
import { AUTO_ID, providerFailure } from './chat';
import { mediaFailure, URL_SECONDS } from './files';
/** Largest upload: hosting refuses request bodies much over 4 MB. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
/** Largest response with images inline (b64_json), for the same reason. */
const MAX_INLINE_CHARS = 4_000_000;

const common = {
  model: z.string().min(1, 'Name an image model.').max(80),
  prompt: z.string().trim().min(1, 'Describe the image you want.').max(4000, 'Prompts can be at most 4,000 characters.'),
  n: z.coerce.number().int().min(1).max(4).optional(),
  size: z.string().max(11).optional(),
  response_format: z.enum(['url', 'b64_json'], 'response_format is “url” or “b64_json”.').optional(),
  user: z.string().max(128).optional(),
};
const generationSchema = z.object(common).loose();

type Parsed = { model: string; prompt: string; n?: number; size?: string; response_format?: 'url' | 'b64_json' };

function parseWith<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw errors.invalid(issue.message, issue.path.join('.') || undefined);
  }
  return parsed.data;
}

function baseLog(ctx: GatewayContext, endpoint: string, requestedModel: string): ImageLog {
  const { caller, requestId } = ctx;
  return { userId: caller.userId, workspaceId: caller.workspaceId, requestId, source: 'api', apiKeyId: caller.keyId, endpoint, requestedModel };
}

/** Records a request refused before any model was called. */
async function refuse(log: ImageLog, kind: 'image_generation' | 'image_edit', e: ApiError): Promise<never> {
  await recordAiEvent({ ...log, kind, provider: 'none', model: log.requestedModel ?? '', status: 'error', httpStatus: e.status, errorCode: e.code, error: e.message });
  throw e;
}

/** Holds the request's credits, or records and throws the refusal. */
async function hold(ctx: GatewayContext, log: ImageLog, kind: 'image_generation' | 'image_edit', m: ImageModel, n: number): Promise<ImageLog> {
  const h = await holdCredits(ctx.caller, { modelId: m.model.id, kind, estimate: { images: n }, requestId: ctx.requestId });
  if (h.refusal) return refuse(log, kind, h.refusal);
  return { ...log, reservationId: h.reservationId };
}

/** The named image model, checked against what this request asks it to do. */
async function pickModel(ctx: GatewayContext, v: Parsed, op: 'generate' | 'edit', log: ImageLog): Promise<{ m: ImageModel; size?: string; n: number }> {
  const kind = op === 'generate' ? 'image_generation' : 'image_edit';
  if (v.model === AUTO_ID) {
    return refuse(log, kind, errors.invalid('DAZUVO Auto chooses chat models only. Name an image model from GET /v1/models.', 'model', 'unsupported_model'));
  }
  const noFeature = featureRefusal(ctx.caller, op === 'generate' ? 'image_generation' : 'image_editing');
  if (noFeature) return refuse(log, kind, noFeature);
  const found = await loadImageModel(ctx.caller.admin, v.model, ctx.caller.models);
  if (found.ok || found.model) {
    const noModel = modelRefusal(ctx.caller, found.ok ? found.value.model : found.model!);
    if (noModel) return refuse(log, kind, noModel);
  }
  if (!found.ok) {
    if (found.reason === 'not_found') {
      return refuse(log, kind, errors.notFound(`There is no model “${v.model}” available to this key. GET /v1/models lists the ones you can use.`, 'model_not_found'));
    }
    if (found.reason === 'not_image') {
      return refuse(log, kind, errors.invalid(`${found.model!.display_name} doesn’t make images. Name an image model from GET /v1/models.`, 'model', 'unsupported_model'));
    }
    return refuse(log, kind, new ApiError(503, 'model_unavailable', 'model_unavailable', `${found.model!.display_name} isn’t available right now.`, { retryAfter: 30 }));
  }
  const m = found.value;
  const name = m.model.display_name;
  if (op === 'generate' && !m.caps.generate) return refuse(log, kind, errors.invalid(`${name} can’t make images from a prompt. Use POST /v1/images/edits with it.`, 'model', 'unsupported_operation'));
  if (op === 'edit' && !m.caps.edit) return refuse(log, kind, errors.invalid(`${name} can’t edit images.`, 'model', 'unsupported_operation'));
  const n = v.n ?? 1;
  if (n > m.caps.maxImages) return refuse(log, kind, errors.invalid(`${name} makes at most ${m.caps.maxImages} image${m.caps.maxImages === 1 ? '' : 's'} per request.`, 'n'));
  let size = v.size;
  if (size !== undefined && !parseSize(size)) return refuse(log, kind, errors.invalid('Give size as WIDTHxHEIGHT, such as 1024x1024 (64–4096 pixels a side).', 'size', 'unsupported_size'));
  if (m.caps.sizes.length) {
    if (size === undefined) size = m.caps.sizes[0];
    else if (!m.caps.sizes.includes(size)) return refuse(log, kind, errors.invalid(`${name} makes these sizes: ${m.caps.sizes.join(', ')}.`, 'size', 'unsupported_size'));
  }
  return { m, size, n };
}

function failure(e: unknown, requestId: string): ApiError {
  if (e instanceof AiProviderError) return providerFailure(e);
  return mediaFailure(e, requestId);
}

async function respond(ctx: GatewayContext, run: ReturnType<typeof imageRun>, m: ImageModel, v: Parsed, files: StoredImage[]) {
  const format = v.response_format ?? 'url';
  const meta = {
    request_id: ctx.requestId,
    requested_model: v.model,
    served_by: run.outcome.deployment.kind === 'external' ? 'external_provider' : 'dazuvo',
    deployment_fallback: run.outcome.fallback,
  };
  const about = (f: StoredImage) => ({ id: f.id, mime_type: f.mimeType, width: f.width, height: f.height });
  let data: Record<string, unknown>[];
  if (format === 'b64_json') {
    const encoded = files.map((f) => Buffer.from(f.data).toString('base64'));
    if (encoded.reduce((s, x) => s + x.length, 0) > MAX_INLINE_CHARS) {
      throw new ApiError(
        413,
        'invalid_request_error',
        'response_too_large',
        `The images are too large to return inline. They were kept: fetch them with GET /v1/files/{id} (${files.map((f) => f.id).join(', ')}), or ask for response_format “url”.`,
      );
    }
    data = files.map((f, i) => ({ ...about(f), b64_json: encoded[i] }));
  } else {
    data = await Promise.all(
      files.map(async (f) => {
        const link = await signedFileUrl(ctx.caller.admin, f.path, URL_SECONDS);
        return { ...about(f), url: link.url, expires_at: link.expiresAt };
      }),
    );
  }
  return { status: 200, body: { created: Math.floor(Date.now() / 1000), model: m.model.slug, data, dazuvo: meta } };
}

/** Runs the request, records it, and turns failures into API errors. */
async function execute(ctx: GatewayContext, run: ReturnType<typeof imageRun>, m: ImageModel, v: Parsed, work: () => Promise<StoredImage[]>) {
  let files: StoredImage[];
  try {
    files = await work();
  } catch (e) {
    const err = failure(e, ctx.requestId);
    await run.record('error', { httpStatus: err.status, error: err.message, errorCode: err.code });
    throw err;
  }
  await run.record('ok', { httpStatus: 200 });
  try {
    return await respond(ctx, run, m, v, files);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw failure(e, ctx.requestId);
  }
}

function noInlineIdempotency(ctx: GatewayContext, v: Parsed) {
  if (v.response_format === 'b64_json' && ctx.req.headers.get('idempotency-key')) {
    throw errors.invalid('Idempotency-Key isn’t supported with response_format “b64_json”. Use “url”, which can be replayed.', 'Idempotency-Key', 'idempotency_not_supported');
  }
}

// ─────────────────────────── POST /v1/images/generations ───────────────────────────

export async function imageGenerations(ctx: GatewayContext): Promise<Response> {
  const { raw, body } = await readJson(ctx.req);
  const v = parseWith(generationSchema, body);
  noInlineIdempotency(ctx, v);
  const log = baseLog(ctx, 'images.generations', v.model);
  const { m, size, n } = await pickModel(ctx, v, 'generate', log);
  return withIdempotency(ctx, raw, async () => {
    const run = imageRun(ctx.caller.admin, m, await hold(ctx, log, 'image_generation', m, n));
    return execute(ctx, run, m, v, () => run.generate({ prompt: v.prompt, n, size, signal: ctx.req.signal }));
  });
}

// ─────────────────────────── POST /v1/images/edits ───────────────────────────

const editSchema = z.object({ ...common, image_file_id: z.string().max(64).optional() }).loose();
const EDIT_INPUT = new Set(['image/png', 'image/jpeg', 'image/webp']);

async function readForm(req: Request): Promise<{ form: FormData; fingerprint: string }> {
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('multipart/form-data')) {
    throw errors.invalid('Send the image as multipart/form-data.', undefined, 'unsupported_content_type');
  }
  const tooLarge = () => new ApiError(413, 'invalid_request_error', 'body_too_large', 'The request body is larger than 4 MB.');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_UPLOAD_BYTES) throw tooLarge();
  const buf = await req.arrayBuffer();
  if (buf.byteLength > MAX_UPLOAD_BYTES) throw tooLarge();
  try {
    const form = await new Response(buf, { headers: { 'content-type': req.headers.get('content-type')! } }).formData();
    return { form, fingerprint: createHash('sha256').update(Buffer.from(buf)).digest('hex') };
  } catch {
    throw errors.invalid('The form couldn’t be read. Send it as multipart/form-data.', undefined, 'invalid_request');
  }
}

async function upload(entry: FormDataEntryValue | null, param: string): Promise<Uint8Array | null> {
  if (entry === null) return null;
  if (typeof entry === 'string') throw errors.invalid(`Send ${param} as a file.`, param);
  return new Uint8Array(await entry.arrayBuffer());
}

export async function imageEdits(ctx: GatewayContext): Promise<Response> {
  const { form, fingerprint } = await readForm(ctx.req);
  const fields = Object.fromEntries([...form.entries()].filter(([, val]) => typeof val === 'string'));
  const v = parseWith(editSchema, fields);
  noInlineIdempotency(ctx, v);
  const log = baseLog(ctx, 'images.edits', v.model);

  // The image: uploaded with the request, or one this workspace already has.
  const uploaded = await upload(form.get('image'), 'image');
  if (uploaded && v.image_file_id) throw errors.invalid('Send either image or image_file_id, not both.', 'image');
  let bytes = uploaded;
  if (!bytes && v.image_file_id) {
    try {
      bytes = (await useFile(ctx.caller.admin, ctx.caller.workspaceId, v.image_file_id, 'image')).bytes;
    } catch (e) {
      throw failure(e, ctx.requestId);
    }
  }
  if (!bytes) throw errors.invalid('Send the image to edit as image (a file), or image_file_id.', 'image');
  const info = sniffImage(bytes);
  if (!info || !EDIT_INPUT.has(info.mimeType)) throw errors.invalid('The image must be a PNG, JPEG or WebP file.', 'image', 'unsupported_image');
  const image: AiAttachment = { name: `image.${EXTENSION[info.mimeType]}`, mimeType: info.mimeType, data: bytes };

  let mask: AiAttachment | undefined;
  const maskBytes = await upload(form.get('mask'), 'mask');
  if (maskBytes) {
    const m = sniffImage(maskBytes);
    if (m?.mimeType !== 'image/png') throw errors.invalid('The mask must be a PNG file, transparent where the image should change.', 'mask', 'unsupported_image');
    if (info.width !== null && (m.width !== info.width || m.height !== info.height)) {
      throw errors.invalid(`The mask must be the same size as the image (${info.width}x${info.height}).`, 'mask', 'unsupported_image');
    }
    mask = { name: 'mask.png', mimeType: 'image/png', data: maskBytes };
  }

  const { m, size, n } = await pickModel(ctx, v, 'edit', log);
  return withIdempotency(ctx, fingerprint, async () => {
    const run = imageRun(ctx.caller.admin, m, await hold(ctx, log, 'image_edit', m, n));
    return execute(ctx, run, m, v, () => run.edit({ prompt: v.prompt, n, size, image, mask, signal: ctx.req.signal }));
  });
}
