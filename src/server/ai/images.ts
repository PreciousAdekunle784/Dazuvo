import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { deploymentsOf, enabledModels, imageCapabilitiesOf, loadRoutingContext, recordAiEvent, type AiEvent, type ImageCapabilities, type ModelRow } from './catalog';
import { sniffImage, type ImageType } from './imageFormat';
import { keepFiles } from './media';
import { runOnDeployments, type Deployment, type Outcome } from './routing';
import { AiProviderError, type AiAttachment, type GeneratedImage } from './types';

/**
 * Core image path: generation and edits on the image models in the registry,
 * with the same routing, failover, concurrency limits and request log as text.
 *
 * Every image a model returns is checked by its bytes (PNG, JPEG or WebP, at
 * most 20 MB) before it's kept, privately (media.ts), with a record of the
 * request that made it.
 */

type Client = SupabaseClient<Database>;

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

export type ImageLog = Pick<AiEvent, 'userId' | 'workspaceId' | 'requestId' | 'source' | 'apiKeyId' | 'endpoint' | 'requestedModel' | 'reservationId'> & {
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
  const kept = await keepFiles(
    admin,
    { workspaceId: log.workspaceId, requestId: log.requestId, apiKeyId: log.apiKeyId, userId: log.userId, model: { id: m.model.id, slug: m.model.slug } },
    checked.map((img) => ({ kind: 'image', purpose, mimeType: img.mimeType, data: img.data, width: img.width, height: img.height })),
  );
  return kept.map((k, i) => ({ ...k, mimeType: checked[i]!.mimeType, data: checked[i]!.data }));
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
