import 'server-only';
import { z } from 'zod';
import { AUTO } from '@/lib/ai';
import {
  AiProviderError,
  capabilitiesOf,
  deploymentsOf,
  enabledModels,
  loadRoutingContext,
  recordAiEvent,
  resolveModel,
  type AiMessage,
  type Deployment,
  type ModelRow,
} from '@/server/ai/provider';
import { businessContextBlock, runText, systemPrompt } from '@/server/ai/text';
import { ApiError, errorBody, errors } from './errors';
import { json, readJson, withIdempotency, type GatewayContext } from './handler';

/** The public ID of DAZUVO Auto in the API. */
export const AUTO_ID = 'dazuvo-auto';

// ─────────────────────────── /v1/models ───────────────────────────

export function publicModel(row: ModelRow, deployments: Deployment[]) {
  const caps = capabilitiesOf(row, deployments);
  return {
    id: row.slug,
    object: 'model' as const,
    created: Math.floor(new Date(row.created_at).getTime() / 1000),
    owned_by: 'dazuvo',
    name: row.display_name,
    description: row.description,
    category: row.category,
    modalities: { input: caps.attachments ? ['text', 'image', 'file'] : ['text'], output: ['text'] },
    context_window: row.context_window,
    version: row.version || null,
  };
}

/** Models this key can use right now: enabled, reachable, and on the key's allow-list if it has one. */
export async function modelsFor(ctx: GatewayContext) {
  const [all, routing] = await Promise.all([enabledModels(ctx.caller.admin), loadRoutingContext()]);
  const settings = routing.settings;
  const rows = all
    .filter((r) => !ctx.caller.models || ctx.caller.models.has(r.id))
    .map((r) => ({ row: r, deployments: deploymentsOf(r, routing) }))
    .filter((x) => x.deployments.length > 0);
  const auto =
    rows.length > 0 && (settings?.auto_enabled ?? true)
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

function asText(c: z.infer<typeof content> | null, i: number): string {
  if (c === null) return '';
  if (typeof c === 'string') return c;
  return c
    .map((p, j) => {
      if (p.type === 'text' && typeof (p as { text?: unknown }).text === 'string') return (p as { text: string }).text;
      throw errors.invalid(
        `Content of type “${p.type}” isn’t supported on this endpoint yet. Send text parts only.`,
        `messages[${i}].content[${j}]`,
        'unsupported_content',
      );
    })
    .join('\n');
}

function parseChat(body: unknown) {
  const parsed = chatSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw errors.invalid(issue.message, issue.path.join('.') || undefined);
  }
  const v = parsed.data;
  const system: string[] = [];
  const messages: AiMessage[] = [];
  let chars = 0;
  v.messages.forEach((m, i) => {
    const text = asText(m.content as z.infer<typeof content> | null, i);
    chars += text.length;
    if (m.role === 'system' || m.role === 'developer') system.push(text);
    else messages.push({ role: m.role, content: text });
  });
  if (chars > MAX_CHARS) throw errors.invalid(`Messages can total at most ${MAX_CHARS.toLocaleString('en-US')} characters.`, 'messages', 'context_too_large');
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  if (!lastUser) throw errors.invalid('Include at least one user message.', 'messages');
  return {
    v,
    businessContext: v.dazuvo?.business_context === true,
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

function providerFailure(e: AiProviderError): ApiError {
  if (e.code === 'rate_limited') return new ApiError(503, 'upstream_error', 'upstream_busy', 'The model is busy. Retry shortly.', { retryAfter: 5 });
  if (e.code === 'unavailable') return new ApiError(503, 'model_unavailable', 'upstream_unavailable', 'The model couldn’t be reached. Retry shortly.', { retryAfter: 5 });
  return new ApiError(502, 'upstream_error', `upstream_${e.code}`, 'The model couldn’t complete this request.');
}

export async function chatCompletions(ctx: GatewayContext): Promise<Response> {
  const { raw, body } = await readJson(ctx.req);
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

  // Resolve the requested model. A named model is used exactly or refused; Auto reports what it chose.
  let selection: string;
  if (chat.v.model === AUTO_ID) selection = AUTO;
  else {
    const { data: row } = await caller.admin.from('ai_models').select('id, enabled').eq('slug', chat.v.model).maybeSingle();
    if (!row || !row.enabled || (caller.models && !caller.models.has(row.id))) {
      await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: 404, errorCode: 'model_not_found', error: 'Unknown or unavailable model' });
      throw errors.notFound(`There is no model “${chat.v.model}” available to this key. GET /v1/models lists the ones you can use.`, 'model_not_found');
    }
    selection = row.id;
  }
  const resolved = await resolveModel(caller.admin, { selection, prompt: chat.prompt, needs: { attachments: false, webSearch: false }, allowed: caller.models });
  if (!resolved.ok) {
    await recordAiEvent({ ...base, provider: 'none', model: chat.v.model, status: 'error', httpStatus: 503, errorCode: resolved.code, error: resolved.message });
    throw new ApiError(503, 'model_unavailable', resolved.code, resolved.message, { retryAfter: 30 });
  }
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
  // Core text generation: the same routing, failover and request log as the dashboard.
  const run = (signal: AbortSignal) =>
    runText(resolved, { system: systemPrompt(chat.system, brain), messages: chat.messages, options: chat.options, signal }, { ...base, businessContext: brain !== null });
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
    const r = run(abort);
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
    const r = run(ctx.req.signal);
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
