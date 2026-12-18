import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables } from '@/lib/database.types';
import { deploymentsOf, enabledModels, imageCapabilitiesOf, loadRoutingContext, recordAiEvent, type AiEvent, type ImageCapabilities, type ModelRow } from './catalog';
import { EXTENSION, sniffImage, type ImageType } from './imageFormat';
import { runOnDeployments, type Deployment, type Outcome } from './routing';
import { AiProviderError, type AiAttachment, type GeneratedImage } from './types';

/**
 * Core image path: generation and edits on the image models in the registry,
 * with the same routing, failover, concurrency limits and request log as text.
 *
 * Every image a model returns is checked by its bytes (PNG, JPEG or WebP, at
 * most 20 MB) before it's kept. Kept images are private: objects in the
 * `ai-media` bucket, which only the server can read, each with an ai_files row
 * that ties it to its workspace and the request that made it.
 */

type Client = SupabaseClient<Database>;
export type AiFile = Tables<'ai_files'>;

export const MEDIA_BUCKET = 'ai-media';
/** Largest image DAZUVO keeps from a model. */
export const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;
const OUTPUT_TYPES: ReadonlySet<ImageType> = new Set(['image/png', 'image/jpeg', 'image/webp']);

export type ImageModel = { model: ModelRow; deployments: Deployment[]; failover: boolean; caps: ImageCapabilities };

/**
 * An enabled image model by its public ID, if the caller may use it.
 * `not_found`: no such enabled model, or not on the allow-list. `not_image`: it's
 * a text model. `unavailable`: no deployment can serve it now.
 */
export async function loadImageModel(
  client: Client,
  slug: string,
  allowed: ReadonlySet<string> | null,
): Promise<{ ok: true; value: ImageModel } | { ok: false; reason: 'not_found' | 'not_image' | 'unavailable'; model?: ModelRow }> {
  const [rows, ctx] = await Promise.all([enabledModels(client), loadRoutingContext()]);
  const model = rows.find((r) => r.slug === slug && (!allowed || allowed.has(r.id)));
  if (!model) return { ok: false, reason: 'not_found' };
  if (model.modality !== 'image') return { ok: false, reason: 'not_image', model };
  const deployments = deploymentsOf(model, ctx);
  if (!deployments.length) return { ok: false, reason: 'unavailable', model };
  return { ok: true, value: { model, deployments, failover: ctx.failover, caps: imageCapabilitiesOf(model) } };
}

export type StoredImage = { id: string; path: string; mimeType: ImageType; width: number | null; height: number | null; sizeBytes: number; data: Uint8Array };

/** Keeping the images failed after the model produced them. */
export class StorageFailure extends Error {}

export type ImageLog = Pick<AiEvent, 'userId' | 'workspaceId' | 'requestId' | 'source' | 'apiKeyId' | 'endpoint' | 'requestedModel'> & {
  workspaceId: string;
  requestId: string;
};

/** Keeps the images a model returned, after checking each one's bytes. */
async function store(admin: Client, images: GeneratedImage[], n: number, purpose: 'generated' | 'edited', m: ImageModel, log: ImageLog): Promise<StoredImage[]> {
  const checked = images.slice(0, n).map((img) => {
    const info = sniffImage(img.data);
    if (!info || !OUTPUT_TYPES.has(info.mimeType) || img.data.byteLength > MAX_OUTPUT_BYTES) {
      throw new AiProviderError('The model server returned something that isn’t a usable image.', 'failed');
    }
    return { ...info, data: img.data };
  });
  const kept: StoredImage[] = [];
  try {
    for (const img of checked) {
      const id = randomUUID();
      const path = `${log.workspaceId}/images/${id}.${EXTENSION[img.mimeType]}`;
      const { error: upError } = await admin.storage.from(MEDIA_BUCKET).upload(path, img.data, { contentType: img.mimeType, upsert: false });
      if (upError) throw new StorageFailure(upError.message);
      kept.push({ id, path, mimeType: img.mimeType, width: img.width, height: img.height, sizeBytes: img.data.byteLength, data: img.data });
    }
    const { error } = await admin.from('ai_files').insert(
      kept.map((k) => ({
        id: k.id,
        workspace_id: log.workspaceId,
        purpose,
        storage_path: k.path,
        mime_type: k.mimeType,
        size_bytes: k.sizeBytes,
        width: k.width,
        height: k.height,
        request_id: log.requestId,
        api_key_id: log.apiKeyId ?? null,
        user_id: log.userId,
        model_id: m.model.id,
        model_slug: m.model.slug,
      })),
    );
    if (error) throw new StorageFailure(error.message);
    return kept;
  } catch (e) {
    // Nothing is left behind without its record.
    if (kept.length) await admin.storage.from(MEDIA_BUCKET).remove(kept.map((k) => k.path));
    throw e;
  }
}

export type ImageInput = { prompt: string; n: number; size?: string; signal: AbortSignal };

/**
 * One image request. `generate` or `edit` runs it on the model's deployments and
 * keeps the results; `record` writes the request log; `outcome` says which
 * deployment answered.
 */
export function imageRun(admin: Client, m: ImageModel, log: ImageLog) {
  const outcome: Outcome = { deployment: m.deployments[0]!, attempts: 0, fallback: false };
  const started = Date.now();
  let kind: 'image_generation' | 'image_edit' = 'image_generation';
  let count = 0;
  const run = async (purpose: 'generated' | 'edited', input: ImageInput, call: (d: Deployment) => Promise<GeneratedImage[]>) => {
    const images = await runOnDeployments(m.deployments, input.signal, { failover: m.failover, outcome }, call);
    const kept = await store(admin, images, input.n, purpose, m, log);
    count = kept.length;
    return kept;
  };
  return {
    outcome,
    generate(input: ImageInput) {
      kind = 'image_generation';
      return run('generated', input, (d) => d.connection.images!.generate({ model: d.providerModelId, prompt: input.prompt, n: input.n, size: input.size, signal: input.signal }));
    },
    edit(input: ImageInput & { image: AiAttachment; mask?: AiAttachment }) {
      kind = 'image_edit';
      return run('edited', input, (d) =>
        d.connection.images!.edit({ model: d.providerModelId, prompt: input.prompt, n: input.n, size: input.size, image: input.image, mask: input.mask, signal: input.signal }),
      );
    },
    record(status: 'ok' | 'error', extra: { httpStatus?: number; error?: string; errorCode?: string } = {}) {
      const d = outcome.deployment;
      return recordAiEvent({
        ...log,
        kind,
        provider: d.connection.id,
        model: d.providerModelId,
        modelRef: m.model.id,
        selection: 'chosen',
        status,
        images: count,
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

// ─────────────────────────── Kept files ───────────────────────────

/** A kept file of this workspace, or null. Files of other workspaces are never returned. */
export async function workspaceFile(admin: Client, workspaceId: string, id: string): Promise<AiFile | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const { data } = await admin.from('ai_files').select('*').eq('id', id).eq('workspace_id', workspaceId).maybeSingle();
  return data;
}

export async function fileBytes(admin: Client, file: AiFile): Promise<Uint8Array> {
  const { data, error } = await admin.storage.from(file.bucket).download(file.storage_path);
  if (error || !data) throw new StorageFailure(error?.message ?? 'missing object');
  return new Uint8Array(await data.arrayBuffer());
}

/** A link to the file that works for `seconds`, then stops. */
export async function signedFileUrl(admin: Client, path: string, seconds: number): Promise<{ url: string; expiresAt: string }> {
  const { data, error } = await admin.storage.from(MEDIA_BUCKET).createSignedUrl(path, seconds);
  if (error || !data) throw new StorageFailure(error?.message ?? 'no signed URL');
  return { url: data.signedUrl, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
}

export async function deleteFile(admin: Client, file: AiFile) {
  const { error: objError } = await admin.storage.from(file.bucket).remove([file.storage_path]);
  if (objError) throw new StorageFailure(objError.message);
  const { error } = await admin.from('ai_files').delete().eq('id', file.id).eq('workspace_id', file.workspace_id);
  if (error) throw new StorageFailure(error.message);
}
