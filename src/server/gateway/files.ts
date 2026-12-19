import 'server-only';
import { z } from 'zod';
import {
  AUDIO_FILE_TYPES,
  createUpload,
  deleteFile,
  FileError,
  IMAGE_FILE_TYPES,
  maxBytesFor,
  readyFile,
  signedFileUrl,
  StorageFailure,
  VIDEO_FILE_TYPES,
  workspaceFile,
  type AiFile,
  type FileKind,
} from '@/server/ai/media';
import { ApiError, errors } from './errors';
import { json, readJson, type GatewayContext } from './handler';

/**
 * Files DAZUVO keeps for a workspace: images, audio and video that models made,
 * and inputs callers uploaded. A key reaches its own workspace's files only: any
 * other ID is "not found", whether or not it exists elsewhere. Image files need
 * the `images` permission, audio files `audio`, video files `video`.
 */

/** How long the links in a response work. GET /v1/files/{id} gives a fresh one. */
export const URL_SECONDS = 3600;

/** Turns file problems into API errors; anything else is rethrown. */
export function mediaFailure(e: unknown, requestId: string): ApiError {
  if (e instanceof FileError) {
    if (e.code === 'file_not_found') return errors.notFound(e.message, e.code);
    if (e.code === 'upload_incomplete') return new ApiError(409, 'invalid_request_error', e.code, e.message);
    return errors.invalid(e.message, undefined, e.code);
  }
  if (e instanceof StorageFailure) {
    console.error(`[api] ${requestId} file storage failed:`, e.message);
    return new ApiError(503, 'service_unavailable', 'storage_unavailable', 'The file store couldn’t be reached. Retry shortly.', { retryAfter: 10 });
  }
  throw e;
}

const scopeFor = (kind: string) => (kind === 'image' ? 'images' : kind === 'video' ? 'video' : 'audio');

/** Image files need the `images` permission, audio files `audio` and video files `video`. */
export function requireFileScope(ctx: GatewayContext, kind: string) {
  const scope = scopeFor(kind);
  if (!ctx.caller.scopes.has(scope)) throw errors.forbidden(`This API key doesn’t have the “${scope}” permission, which ${kind} files need.`, 'missing_scope');
}

/** The file ID from /v1/files/{id} or /v1/files/{id}/content. */
function idOf(req: Request) {
  return new URL(req.url).pathname.split('/')[3] ?? '';
}

async function find(ctx: GatewayContext): Promise<AiFile> {
  const file = await workspaceFile(ctx.caller.admin, ctx.caller.workspaceId, idOf(ctx.req));
  if (!file) throw errors.notFound('There is no file with that ID in this key’s workspace.', 'file_not_found');
  requireFileScope(ctx, file.kind);
  return file;
}

function describe(file: AiFile) {
  return {
    id: file.id,
    object: 'file' as const,
    kind: file.kind,
    purpose: file.purpose,
    status: file.status,
    mime_type: file.mime_type,
    size_bytes: file.size_bytes,
    width: file.width,
    height: file.height,
    model: file.model_slug,
    request_id: file.request_id,
    created: Math.floor(new Date(file.created_at).getTime() / 1000),
  };
}

/** GET /v1/files/{id}: what the file is, with a link that works for an hour. An upload still waiting for its bytes says so. */
export async function getFile(ctx: GatewayContext): Promise<Response> {
  let file = await find(ctx);
  try {
    if (file.status === 'pending') {
      try {
        file = (await readyFile(ctx.caller.admin, file)).file;
      } catch (e) {
        if (e instanceof FileError && e.code === 'upload_incomplete') return json({ ...describe(file), url: null, expires_at: null }, ctx.requestId);
        throw e;
      }
    }
    const link = await signedFileUrl(ctx.caller.admin, file.storage_path, URL_SECONDS);
    return json({ ...describe(file), url: link.url, expires_at: link.expiresAt }, ctx.requestId);
  } catch (e) {
    throw mediaFailure(e, ctx.requestId);
  }
}

/** GET /v1/files/{id}/content: the file itself. */
export async function getFileContent(ctx: GatewayContext): Promise<Response> {
  const found = await find(ctx);
  try {
    const { file, bytes } = await readyFile(ctx.caller.admin, found);
    return new Response(bytes as BodyInit, {
      headers: {
        'Content-Type': file.mime_type,
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `inline; filename="${file.id}.${file.storage_path.split('.').pop()}"`,
      },
    });
  } catch (e) {
    throw mediaFailure(e, ctx.requestId);
  }
}

/** DELETE /v1/files/{id}: removes the file for good. Links already handed out stop working. */
export async function removeFile(ctx: GatewayContext): Promise<Response> {
  const file = await find(ctx);
  try {
    await deleteFile(ctx.caller.admin, file);
  } catch (e) {
    throw mediaFailure(e, ctx.requestId);
  }
  return json({ id: file.id, object: 'file', deleted: true }, ctx.requestId);
}

// ─────────────────────────── POST /v1/files ───────────────────────────

const uploadSchema = z
  .object({
    kind: z.enum(['image', 'audio', 'video'], 'kind is “image”, “audio” or “video”.'),
    mime_type: z.string().max(40),
    size_bytes: z.int('size_bytes is a whole number of bytes.').min(1),
  })
  .loose()
  .refine((v) => v.size_bytes <= maxBytesFor(v.kind), { path: ['size_bytes'], message: 'Images and audio can be at most 25 MB, videos 50 MB.' });

const TYPES: Record<FileKind, readonly string[]> = { image: IMAGE_FILE_TYPES, audio: AUDIO_FILE_TYPES, video: VIDEO_FILE_TYPES };

/**
 * POST /v1/files: registers an upload and returns a link to send the bytes to,
 * straight to storage, for inputs too large to send through the API itself.
 * The bytes are checked the first time the file is used or looked up.
 */
export async function createFile(ctx: GatewayContext): Promise<Response> {
  const { body } = await readJson(ctx.req);
  const parsed = uploadSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw errors.invalid(issue.message, issue.path.join('.') || undefined);
  }
  const v = parsed.data;
  requireFileScope(ctx, v.kind);
  const allowed = TYPES[v.kind];
  if (!allowed.includes(v.mime_type)) throw errors.invalid(`mime_type for ${v.kind} files is one of: ${allowed.join(', ')}.`, 'mime_type', `unsupported_${v.kind}`);
  try {
    const { caller, requestId } = ctx;
    const up = await createUpload(caller.admin, { workspaceId: caller.workspaceId, requestId, apiKeyId: caller.keyId, userId: caller.userId }, { kind: v.kind as FileKind, mimeType: v.mime_type, sizeBytes: v.size_bytes });
    return json(
      { id: up.id, object: 'file', kind: v.kind, purpose: 'uploaded', status: 'pending', upload: { url: up.url, method: 'PUT', headers: { 'Content-Type': v.mime_type }, expires_at: up.expiresAt } },
      requestId,
      201,
    );
  } catch (e) {
    throw mediaFailure(e, ctx.requestId);
  }
}
