import 'server-only';
import { featureRefusal, holdCredits, modelRefusal } from './plan';
import { chatEstimate } from '@/server/billing/creditRules';
import { z } from 'zod';
import { AUTO } from '@/lib/ai';
import {
  AiProviderError,
  capabilitiesOf,
  deploymentsOf,
  enabledModels,
  imageCapabilitiesOf,
  audioCapabilitiesOf,
  loadRoutingContext,
  recordAiEvent,
  resolveModel,
  type AiAttachment,
  type AiMessage,
  type Deployment,
  type ModelRow,
} from '@/server/ai/provider';
import { readsVideo, videoCapabilitiesOf } from '@/server/ai/catalog';
import { businessContextBlock, runText, systemPrompt } from '@/server/ai/text';
import { useFile } from '@/server/ai/media';
import { mediaFailure } from './files';
import { EXTENSION, parseDataUrl, sniffImage, type ImageType } from '@/server/ai/imageFormat';
import { ApiError, errorBody, errors } from './errors';
import { json, readJson, withIdempotency, type GatewayContext } from './handler';

/** The public ID of DAZUVO Auto in the API. */
export const AUTO_ID = 'dazuvo-auto';

// ─────────────────────────── /v1/models ───────────────────────────

export function publicModel(row: ModelRow, deployments: Deployment[]) {
  if (row.modality === 'image') {
    const img = imageCapabilitiesOf(row);
    return {
      id: row.slug,
      object: 'model' as const,
      created: Math.floor(new Date(row.created_at).getTime() / 1000),
      owned_by: 'dazuvo',
      name: row.display_name,
      description: row.description,
      category: 'image',
      modalities: { input: img.edit ? ['text', 'image'] : ['text'], output: ['image'] },
      context_window: null,
      version: row.version || null,
      images: { generations: img.generate, edits: img.edit, sizes: img.sizes, max_images: img.maxImages },
    };
  }
  if (row.modality === 'audio') {
    const a = audioCapabilitiesOf(row);
    return {
      id: row.slug,
      object: 'model' as const,
      created: Math.floor(new Date(row.created_at).getTime() / 1000),
      owned_by: 'dazuvo',
      name: row.display_name,
      description: row.description,
      category: 'audio',
      modalities: a.task === 'speech' ? { input: ['text'], output: ['audio'] } : { input: ['audio'], output: ['text'] },
      context_window: null,
      version: row.version || null,
      audio: { task: a.task, voices: a.task === 'speech' ? a.voices : [] },
    };
  }
  if (row.modality === 'video') {
    const v = videoCapabilitiesOf(row);
    return {
      id: row.slug,
      object: 'model' as const,
      created: Math.floor(new Date(row.created_at).getTime() / 1000),
      owned_by: 'dazuvo',
      name: row.display_name,
      description: row.description,
      category: 'video',
      modalities: { input: v.fromImage ? ['text', 'image'] : ['text'], output: ['video'] },
      context_window: null,
      version: row.version || null,
      video: { task: v.task, durations: v.durations, sizes: v.sizes, from_image: v.fromImage },
    };
  }
  const caps = capabilitiesOf(row, deployments);
  const watches = readsVideo(row);
  return {
    id: row.slug,
    object: 'model' as const,
    created: Math.floor(new Date(row.created_at).getTime() / 1000),
    owned_by: 'dazuvo',
    name: row.display_name,
    description: row.description,
    category: row.category,
    modalities: { input: [...(caps.attachments ? ['text', 'image'] : ['text']), ...(watches ? ['video'] : [])], output: ['text'] },
    context_window: row.context_window,
    version: row.version || null,
    ...(watches ? { video: { understanding: true } } : {}),
  };
}

/** Models this key can use right now: enabled, reachable, and on the key's allow-list if it has one. */
export async function modelsFor(ctx: GatewayContext) {
  const [all, routing] = await Promise.all([enabledModels(ctx.caller.admin), loadRoutingContext()]);
  const settings = routing.settings;
  const rows = all
    .filter((r) => (!ctx.caller.models || ctx.caller.models.has(r.id)) && ctx.caller.plan.models.has(r.id))
    .map((r) => ({ row: r, deployments: deploymentsOf(r, routing) }))
    .filter((x) => x.deployments.length > 0);
  const auto =
    rows.some((x) => x.row.modality === 'text') && (settings?.auto_enabled ?? true)
      ? [
          {
            id: AUTO_ID,
            object: 'model' as const,
            created: 0,
            owned_by: 'dazuvo',
            name: 'DAZUVO Auto',
            description: 'Picks a Fast, Reasoning or Creative model for each request. The model used is reported in each response.',
            category: 'auto',
            modalities: { input: ['text'], output: ['text'] },
            context_window: null,
          },
        ]
      : [];
  return { rows: rows.map((x) => x.row), data: [...auto, ...rows.map((x) => publicModel(x.row, x.deployments))] };
}

// ─────────────────────────── /v1/chat/completions ───────────────────────────

const textPart = z.object({ type: z.literal('text'), text: z.string() });
const content = z.union([z.string(), z.array(z.union([textPart, z.object({ type: z.string() }).loose()])).min(1)]);
const imageUrlPart = z.object({ type: z.literal('image_url'), image_url: z.object({ url: z.string().max(6_000_000), detail: z.string().optional() }).loose() });
const imageFilePart = z.object({ type: z.literal('image_file'), image_file: z.object({ file_id: z.string().max(64) }).loose() });

const chatSchema = z
  .object({
    model: z.string().min(1).max(80),
    messages: z
      .array(z.object({ role: z.enum(['system', 'developer', 'user', 'assistant']), content: z.union([content, z.null()]) }).loose())
      .min(1, 'Send at least one message.')
      .max(500),
    stream: z.boolean().optional(),
    max_tokens: z.int().min(1).max(65_536).optional(),
    max_completion_tokens: z.int().min(1).max(65_536).optional(),
    temperature: z.number().min(0).max(2).optional(),
    top_p: z.number().gt(0).max(1).optional(),
    stop: z.union([z.string().max(100), z.array(z.string().max(100)).max(4)]).optional(),
    n: z.literal(1).optional(),
    user: z.string().max(128).optional(),
    // DAZUVO's own options. Unknown keys inside are refused, so a typo doesn't silently do nothing.
    dazuvo: z
      .object({ business_context: z.boolean().optional() }, 'Send dazuvo as an object.')
      .strict()
      .optional(),
  })
  .loose();

const MAX_CHARS = 400_000;
/** Images a request can carry, across all its messages. */
export const MAX_IMAGES = 8;
/** Chat request bodies can be larger than other JSON bodies, to carry images; hosting caps them a little above 4 MB. */
const MAX_CHAT_BYTES = 4 * 1024 * 1024;
const INPUT_IMAGES: ReadonlySet<ImageType> = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/** An image in a message: sent inline, or a file this workspace already has. */
type ImageRef = { kind: 'inline'; image: AiAttachment } | { kind: 'file'; id: string; param: string };

/**
 * A message's text and images. Images come as base64 `data:` URLs or as DAZUVO
 * file IDs. Web addresses are refused: DAZUVO doesn't fetch URLs it's sent.
 */
function parseContent(c: z.infer<typeof content> | null, i: number, role: string): { text: string; images: ImageRef[] } {
  if (c === null) return { text: '', images: [] };
  if (typeof c === 'string') return { text: c, images: [] };
  const texts: string[] = [];
  const images: ImageRef[] = [];
  c.forEach((p, j) => {
    const param = `messages[${i}].content[${j}]`;
    if (p.type === 'text' && typeof (p as { text?: unknown }).text === 'string') return void texts.push((p as { text: string }).text);
    if (p.type === 'image_url' || p.type === 'image_file') {
      if (role !== 'user') throw errors.invalid('Images can only be sent in user messages.', param, 'unsupported_content');
      if (p.type === 'image_file') {
        const f = imageFilePart.safeParse(p);
        if (!f.success) throw errors.invalid('Give image_file as { "file_id": "…" }.', param);
        return void images.push({ kind: 'file', id: f.data.image_file.file_id, param });
      }
      const u = imageUrlPart.safeParse(p);
      if (!u.success) throw errors.invalid('Give image_url as { "url": "data:image/png;base64,…" }.', param);
      const url = u.data.image_url.url;
      if (/^https?:/i.test(url)) {
        throw errors.invalid('DAZUVO doesn’t fetch images from web addresses. Send the image as a base64 data: URL, or as a DAZUVO file ID.', param, 'remote_url_not_allowed');
      }
      const parsed = parseDataUrl(url);
      const info = parsed && sniffImage(parsed.data);
      if (!parsed || !info || !INPUT_IMAGES.has(info.mimeType)) {
        throw errors.invalid('Images must be base64 data: URLs of PNG, JPEG, WebP or GIF files.', param, 'unsupported_image');
      }
      return void images.push({ kind: 'inline', image: { name: `image-${i + 1}-${j + 1}.${EXTENSION[info.mimeType]}`, mimeType: info.mimeType, data: parsed.data } });
    }
    throw errors.invalid(`Content of type “${p.type}” isn’t supported on this endpoint. Send text and image parts.`, param, 'unsupported_content');
  });
  return { text: texts.join('\n'), images };
}

function parseChat(body: unknown) {
  const parsed = chatSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw errors.invalid(issue.message, issue.path.join('.') || undefined);
  }
  const v = parsed.data;
  const system: string[] = [];
  const messages: (AiMessage & { refs: ImageRef[] })[] = [];
  let chars = 0;
  let imageCount = 0;
  v.messages.forEach((m, i) => {
    const { text, images } = parseContent(m.content as z.infer<typeof content> | null, i, m.role);
    chars += text.length;
    imageCount += images.length;
    if (m.role === 'system' || m.role === 'developer') system.push(text);
    else messages.push({ role: m.role, content: text, refs: images });
  });
  if (imageCount > MAX_IMAGES) throw errors.invalid(`Send at most ${MAX_IMAGES} images per request.`, 'messages', 'too_many_images');
  if (chars > MAX_CHARS) throw errors.invalid(`Messages can total at most ${MAX_CHARS.toLocaleString('en-US')} characters.`, 'messages', 'context_too_large');
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  if (!lastUser) throw errors.invalid('Include at least one user message.', 'messages');
  return {
    v,
    businessContext: v.dazuvo?.business_context === true,
    imageCount,
    chars,
    system: system.join('\n\n'),
    messages,
    prompt: lastUser.content,
    options: {
      temperature: v.temperature,
      topP: v.top_p,
      maxTokens: v.max_completion_tokens ?? v.max_tokens,
      stop: typeof v.stop === 'string' ? [v.stop] : v.stop,
    },
  };
}

/** Turns image references into images: inline ones as sent, file IDs only from the key's own workspace. */
async function withImages(ctx: GatewayContext, messages: (AiMessage & { refs: ImageRef[] })[]): Promise<AiMessage[]> {
  return Promise.all(
    messages.map(async ({ refs, ...m }) => {
      if (!refs.length) return m;
      const attachments: AiAttachment[] = [];
      for (const r of refs) {
        if (r.kind === 'inline') {
          attachments.push(r.image);
          continue;
        }
        try {
          const { file, bytes } = await useFile(ctx.caller.admin, ctx.caller.workspaceId, r.id, 'image');
          attachments.push({ name: `${file.id}.${EXTENSION[file.mime_type as ImageType]}`, mimeType: file.mime_type, data: bytes });
        } catch (e) {
          const err = mediaFailure(e, ctx.requestId);
          throw new ApiError(err.status, err.type, err.code, `${err.message} (${r.param})`, err.extra);
        }
      }
      return { ...m, attachments };
    }),
  );
}

export function providerFailure(e: AiProviderError): ApiError {
  if (e.code === 'rate_limited') {
    // A provider's used-up quota is named (DAZUVO's own wording; the provider's text stays in the server log).
    const quota = e.message.includes('usage limit');
    return new ApiError(503, 'upstream_error', 'upstream_busy', quota ? e.message : 'The model is busy. Retry shortly.', { retryAfter: quota ? 60 : 5 });
  }
  if (e.code === 'unavailable') return new ApiError(503, 'model_unavailable', 'upstream_unavailable', 'The model couldn’t be reached. Retry shortly.', { retryAfter: 5 });
  return new ApiError(502, 'upstream_error', `upstream_${e.code}`, 'The model couldn’t complete this request.');
}

export async function chatCompletions(ctx: GatewayContext): Promise<Response> {
  const { raw, body } = await readJson(ctx.req, MAX_CHAT_BYTES);
  const chat = parseChat(body);
  const { caller, requestId } = ctx;
  const started = Date.now();
  const endpoint = 'chat.completions';
  const base = { userId: caller.userId, workspaceId: caller.workspaceId, kind: 'chat' as const, requestId, source: 'api' as const, apiKeyId: caller.keyId, endpoint, requestedModel: chat.v.model };

  // Business Brain context needs both the key's permission and the request asking for it.
  if (chat.businessContext && !caller.scopes.has('business_context')) {
    await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: 403, errorCode: 'business_context_not_allowed', error: 'Key lacks business_context' });
    throw errors.forbidden(
      'This key isn’t allowed to use the workspace’s Business Brain. A workspace owner or admin can create a key with that permission in Settings → API keys.',
      'business_context_not_allowed',
    );
  }

  // What the workspace's plan includes.
  const planRefusal = (chat.businessContext && featureRefusal(caller, 'business_brain')) || (chat.imageCount > 0 && featureRefusal(caller, 'file_understanding')) || null;
  if (planRefusal) {
    await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: 403, errorCode: planRefusal.code, error: planRefusal.message });
    throw planRefusal;
  }

  // Resolve the requested model. A named model is used exactly or refused; Auto reports what it chose.
  let selection: string;
  if (chat.v.model === AUTO_ID) selection = AUTO;
  else {
    const { data: row } = await caller.admin.from('ai_models').select('id, enabled, modality, display_name').eq('slug', chat.v.model).maybeSingle();
    if (!row || !row.enabled || (caller.models && !caller.models.has(row.id))) {
      await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: 404, errorCode: 'model_not_found', error: 'Unknown or unavailable model' });
      throw errors.notFound(`There is no model “${chat.v.model}” available to this key. GET /v1/models lists the ones you can use.`, 'model_not_found');
    }
    const noModel = modelRefusal(caller, row);
    if (noModel) {
      await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: 403, errorCode: noModel.code, error: noModel.message });
      throw noModel;
    }
    if (row.modality !== 'text') {
      await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: 400, errorCode: 'unsupported_model', error: 'Not a text model' });
      throw errors.invalid(`${row.display_name} isn’t a chat model. Use it with the endpoint for ${row.modality === 'image' ? 'images (POST /v1/images/generations)' : row.modality === 'video' ? 'video (POST /v1/videos/generations)' : 'audio (POST /v1/audio/…)'}, or name a chat model.`, 'model', 'unsupported_model');
    }
    selection = row.id;
  }
  const resolved = await resolveModel(caller.admin, { selection, prompt: chat.prompt, needs: { attachments: chat.imageCount > 0, webSearch: false }, allowed: caller.models, entitled: caller.plan.models });
  if (!resolved.ok) {
    // A model that can't read images is the request's problem, not an outage.
    if (resolved.code === 'needs_capability') {
      const message = selection === AUTO ? 'None of the models available to this key can read images.' : resolved.message.replace('attached files', 'images').replace('remove the files', 'remove the images');
      await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: 400, errorCode: 'unsupported_content', error: message });
      throw errors.invalid(message, 'messages', 'unsupported_content');
    }
    await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: 503, errorCode: resolved.code, error: resolved.message });
    throw new ApiError(503, 'model_unavailable', resolved.code, resolved.message, { retryAfter: 30 });
  }
  const messages = await withImages(ctx, chat.messages);
  const { model, routing } = resolved;

  // The workspace is the key's own, verified at authentication.
  let brain: string | null = null;
  if (chat.businessContext) {
    try {
      brain = await businessContextBlock(caller.admin, caller.workspaceId);
    } catch (e) {
      console.error(`[api] ${requestId} business context unavailable:`, e);
      await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: 503, errorCode: 'business_context_unavailable', error: 'Business context unavailable' });
      throw errors.unavailable('The Business Brain couldn’t be read. Retry shortly, or send the request without it.', 'business_context_unavailable');
    }
  }
  const meta = {
    request_id: requestId,
    requested_model: chat.v.model,
    routing,
    fallback: routing.endsWith(':fallback'),
    ...(chat.businessContext && { business_context: brain ? 'included' : 'empty' }),
  };
  // Credits for the request, held before it runs and settled by its log entry.
  const hold = async () => {
    const h = await holdCredits(caller, {
      modelId: model.id,
      kind: 'chat',
      estimate: chatEstimate(chat.chars + (brain?.length ?? 0), { images: chat.imageCount, maxTokens: chat.options.maxTokens }),
      requestId,
    });
    if (h.refusal) {
      await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: h.refusal.status, errorCode: h.refusal.code, error: h.refusal.message });
      throw h.refusal;
    }
    return h.reservationId;
  };
  // Core text generation: the same routing, failover and request log as the dashboard.
  const run = (signal: AbortSignal, reservationId: string | null) =>
    runText(resolved, { system: systemPrompt(chat.system, brain), messages, options: chat.options, signal }, { ...base, businessContext: brain !== null, reservationId });
  const served = (outcome: ReturnType<typeof run>['outcome']) => ({
    served_by: outcome.deployment.kind === 'external' ? 'external_provider' : 'dazuvo',
    deployment_fallback: outcome.fallback,
  });

  const created = Math.floor(started / 1000);
  const id = `chatcmpl-${requestId}`;

  if (chat.v.stream) {
    if (ctx.req.headers.get('idempotency-key')) throw errors.invalid('Idempotency-Key isn’t supported for streamed responses.', 'Idempotency-Key', 'idempotency_not_supported');
    const encoder = new TextEncoder();
    const send = (c: ReadableStreamDefaultController<Uint8Array>, data: unknown) => c.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
    const chunk = (delta: Record<string, unknown>, finish: string | null = null) => ({
      id,
      object: 'chat.completion.chunk',
      created,
      model: model.slug,
      choices: [{ index: 0, delta, finish_reason: finish }],
    });
    const abort = ctx.req.signal;
    const r = run(abort, await hold());
    const stream = new ReadableStream<Uint8Array>({
      async start(c) {
        try {
          send(c, { ...chunk({ role: 'assistant', content: '' }), dazuvo: meta });
          for await (const ev of r.events) {
            if (ev.type === 'text') send(c, chunk({ content: ev.text }));
          }
          if (abort.aborted) {
            await r.record('stopped', { httpStatus: 200 });
            return c.close();
          }
          send(c, chunk({}, 'stop'));
          send(c, { id, object: 'chat.completion.chunk', created, model: model.slug, choices: [], usage: usageBody(r.usage()), dazuvo: { ...meta, ...served(r.outcome) } });
          c.enqueue(encoder.encode('data: [DONE]\n\n'));
          await r.record('ok', { httpStatus: 200 });
        } catch (e) {
          const err = e instanceof AiProviderError ? providerFailure(e) : new ApiError(500, 'api_error', 'internal_error', 'The response was interrupted.');
          if (!(e instanceof AiProviderError)) console.error(`[api] ${requestId} stream failed:`, e);
          send(c, errorBody(err, requestId));
          await r.record('error', { httpStatus: err.status, error: err.message, errorCode: err.code });
        }
        c.close();
      },
    });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'x-request-id': requestId } });
  }

  return withIdempotency(ctx, raw, async () => {
    let text = '';
    const r = run(ctx.req.signal, await hold());
    try {
      for await (const ev of r.events) {
        if (ev.type === 'text') text += ev.text;
      }
    } catch (e) {
      if (!(e instanceof AiProviderError)) throw e;
      const err = providerFailure(e);
      await r.record('error', { httpStatus: err.status, error: err.message, errorCode: err.code });
      throw err;
    }
    await r.record('ok', { httpStatus: 200 });
    return {
      status: 200,
      body: {
        id,
        object: 'chat.completion',
        created,
        model: model.slug,
        choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
        usage: usageBody(r.usage()),
        dazuvo: { ...meta, ...served(r.outcome) },
      },
    };
  });
}

function usageBody(u: { inputTokens?: number; outputTokens?: number }) {
  return u.inputTokens === undefined && u.outputTokens === undefined
    ? null
    : { prompt_tokens: u.inputTokens ?? 0, completion_tokens: u.outputTokens ?? 0, total_tokens: (u.inputTokens ?? 0) + (u.outputTokens ?? 0) };
}

export async function listModels(ctx: GatewayContext): Promise<Response> {
  const { data } = await modelsFor(ctx);
  return json({ object: 'list', data }, ctx.requestId);
}
