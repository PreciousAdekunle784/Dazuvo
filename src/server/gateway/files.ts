import 'server-only';
import { deleteFile, fileBytes, signedFileUrl, StorageFailure, workspaceFile, type AiFile } from '@/server/ai/images';
import { EXTENSION, type ImageType } from '@/server/ai/imageFormat';
import { ApiError, errors } from './errors';
import { json, type GatewayContext } from './handler';
import { URL_SECONDS } from './images';

/**
 * Files DAZUVO kept for a workspace (images from /v1/images/*). A key reaches
 * its own workspace's files only: any other ID is "not found", whether or not
 * it exists elsewhere.
 */

/** The file ID from /v1/files/{id} or /v1/files/{id}/content. */
function idOf(req: Request) {
  return new URL(req.url).pathname.split('/')[3] ?? '';
}

async function find(ctx: GatewayContext): Promise<AiFile> {
  const file = await workspaceFile(ctx.caller.admin, ctx.caller.workspaceId, idOf(ctx.req));
  if (!file) throw errors.notFound('There is no file with that ID in this key’s workspace.', 'file_not_found');
  return file;
}

function storageError(e: unknown, requestId: string): never {
  if (e instanceof StorageFailure) {
    console.error(`[api] ${requestId} file storage failed:`, e.message);
    throw new ApiError(503, 'service_unavailable', 'storage_unavailable', 'The file store couldn’t be reached. Retry shortly.', { retryAfter: 10 });
  }
  throw e;
}

/** GET /v1/files/{id}: what the file is, with a link that works for an hour. */
export async function getFile(ctx: GatewayContext): Promise<Response> {
  const file = await find(ctx);
  try {
    const link = await signedFileUrl(ctx.caller.admin, file.storage_path, URL_SECONDS);
    return json(
      {
        id: file.id,
        object: 'file',
        kind: file.kind,
        purpose: file.purpose,
        mime_type: file.mime_type,
        size_bytes: file.size_bytes,
        width: file.width,
        height: file.height,
        model: file.model_slug,
        request_id: file.request_id,
        created: Math.floor(new Date(file.created_at).getTime() / 1000),
        url: link.url,
        expires_at: link.expiresAt,
      },
      ctx.requestId,
    );
  } catch (e) {
    storageError(e, ctx.requestId);
  }
}

/** GET /v1/files/{id}/content: the file itself. */
export async function getFileContent(ctx: GatewayContext): Promise<Response> {
  const file = await find(ctx);
  try {
    const bytes = await fileBytes(ctx.caller.admin, file);
    return new Response(bytes as BodyInit, {
      headers: {
        'Content-Type': file.mime_type,
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `inline; filename="${file.id}.${EXTENSION[file.mime_type as ImageType]}"`,
      },
    });
  } catch (e) {
    storageError(e, ctx.requestId);
  }
}

/** DELETE /v1/files/{id}: removes the file for good. Links already handed out stop working. */
export async function removeFile(ctx: GatewayContext): Promise<Response> {
  const file = await find(ctx);
  try {
    await deleteFile(ctx.caller.admin, file);
  } catch (e) {
    storageError(e, ctx.requestId);
  }
  return json({ id: file.id, object: 'file', deleted: true }, ctx.requestId);
}
