import { type NextRequest } from 'next/server';
import { getSession } from '@/server/auth/session';
import { createAdminClient } from '@/server/supabase/admin';
import { AiProviderError, resolveModel, recordAiEvent, capabilitiesOf, streamChat, type AiAttachment, type AiMessage, type Outcome } from '@/server/ai/provider';
import { getBusinessContext, formatContextForPrompt } from '@/server/context/businessContext';
import { consume } from '@/server/security/rateLimit';

export const maxDuration = 120;

/**
 * Streams DAZUVO's reply to the latest message in a conversation, as
 * newline-delimited JSON events:
 *   {"type":"start","id":"<message id>","model":"<display name>","routing":"chosen"|"auto:fast"|…}
 *   {"type":"text","text":"…"}      (repeated)
 *   {"type":"source","title":"…","url":"…"}
 *   {"type":"done","status":"complete"|"stopped"} | {"type":"error","message":"…"}
 *
 * The model is the conversation's selection (a registry model, or DAZUVO Auto,
 * which picks one per request). A chosen model that is unavailable is refused
 * with 409 model_unavailable rather than replaced, so nothing switches silently.
 *
 * Identity is verified with the Auth server, the conversation must belong to
 * the caller (checked under their RLS), and the reply is written by the
 * server only. Closing the request (the Stop button) stops generation and
 * keeps what was written so far, marked as stopped.
 */
const SYSTEM = [
  'You are DAZUVO, an AI strategist for marketing and business growth.',
  'Be specific and practical. Ground advice in the business context provided, and say when information is missing rather than inventing it.',
  'Never invent statistics, customers, results or sources.',
].join(' ');

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'not_found' }, 404);

  const session = await getSession();
  if (!session) return json({ error: 'unauthorized' }, 401);
  if (session.profile.account_status !== 'active') return json({ error: 'forbidden' }, 403);
  const { supabase, profile } = session;

  const admin = createAdminClient();
  if (!admin) return json({ error: 'server_config', message: 'The server isn’t fully configured to save replies.' }, 503);

  const body = (await req.json().catch(() => ({}))) as { retry?: string };
  const retryId = typeof body.retry === 'string' && /^[0-9a-f-]{36}$/i.test(body.retry) ? body.retry : null;

  // Under the caller's RLS: only their own conversation is visible.
  const { data: conversation } = await supabase
    .from('conversations')
    .select('id, workspace_id, mode, use_brain, model_selection')
    .eq('id', id)
    .maybeSingle();
  if (!conversation) return json({ error: 'not_found' }, 404);

  const { data: history } = await supabase
    .from('messages')
    .select('id, role, content, status, updated_at, message_attachments(asset:assets(file_name, mime_type, storage_path))')
    .eq('conversation_id', id)
    .order('created_at', { ascending: true })
    .limit(200);
  let rows = history ?? [];

  if (rows.some((m) => m.status === 'streaming' && Date.parse(m.updated_at) > Date.now() - 2 * 60_000)) {
    return json({ error: 'busy', message: 'DAZUVO is already replying in this conversation.' }, 409);
  }
  // A reply left 'streaming' by a server that stopped mid-way is closed off, so a new one can start.
  const stale = rows.filter((m) => m.status === 'streaming').map((m) => m.id);
  if (stale.length) {
    await admin.from('messages').update({ status: 'error', error: 'This reply was interrupted.' }).in('id', stale);
    rows = rows.map((m) => (stale.includes(m.id) ? { ...m, status: 'error' } : m));
  }

  // Pick the model before changing anything, so a refusal leaves the conversation as it was.
  const turn = (retryId ? rows.at(-2) : rows.at(-1)) ?? null;
  const attachedFiles = turn?.role === 'user' ? (turn.message_attachments ?? []) : [];
  const resolved = await resolveModel(supabase, {
    selection: conversation.model_selection,
    prompt: turn?.content ?? '',
    needs: { attachments: attachedFiles.length > 0, webSearch: conversation.mode === 'research' },
  });
  if (!resolved.ok) {
    const status = resolved.code === 'no_model' ? 503 : 409;
    return json({ error: resolved.code === 'no_model' ? 'not_configured' : resolved.code, message: resolved.message }, status);
  }
  const { model, deployments, routing } = resolved;
  const caps = capabilitiesOf(model, deployments);
  // Updated as deployments are tried; it says which server actually answered.
  const outcome: Outcome = { deployment: deployments[0]!, attempts: 1, fallback: false };

  if (retryId) {
    const last = rows.at(-1);
    if (!last || last.id !== retryId || last.role !== 'assistant') return json({ error: 'not_retryable', message: 'Only the latest reply can be retried.' }, 409);
    if (!(await consume('ai', profile.id))) return json({ error: 'rate_limited', message: 'You’re going very quickly. Wait a minute, then try again.' }, 429);
    await admin.from('messages').delete().eq('id', retryId);
    rows = rows.slice(0, -1);
  }

  const lastTurn = rows.at(-1);
  if (!lastTurn || lastTurn.role !== 'user') return json({ error: 'nothing_to_answer', message: 'There’s no message waiting for a reply.' }, 409);

  // Business Brain context, read under the caller's RLS.
  let system = SYSTEM;
  if (conversation.use_brain) {
    try {
      const context = await getBusinessContext(supabase, conversation.workspace_id);
      system += `\n\n${formatContextForPrompt(context)}`;
    } catch {
      // The conversation continues without context rather than failing.
    }
  }

  const messages: AiMessage[] = rows
    .filter((m) => m.status !== 'error' && m.content.trim())
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));

  const attachments: AiAttachment[] = [];
  if (caps.attachments) {
    for (const a of attachedFiles) {
      const asset = Array.isArray(a.asset) ? a.asset[0] : a.asset;
      if (!asset) continue;
      const { data: file } = await supabase.storage.from('workspace-files').download(asset.storage_path);
      if (file) attachments.push({ name: asset.file_name, mimeType: asset.mime_type, data: new Uint8Array(await file.arrayBuffer()) });
    }
  }

  const { data: reply, error: insertError } = await admin
    .from('messages')
    .insert({ conversation_id: id, role: 'assistant', status: 'streaming', provider: outcome.deployment.connection.id, model: outcome.deployment.providerModelId, model_ref: model.id, routing })
    .select('id')
    .single();
  // The database allows one streaming reply per conversation, which settles simultaneous requests.
  if (insertError?.code === '23505') return json({ error: 'busy', message: 'DAZUVO is already replying in this conversation.' }, 409);
  if (insertError || !reply) return json({ error: 'server_error', message: 'The reply couldn’t be started.' }, 500);

  const abort = new AbortController();
  req.signal.addEventListener('abort', () => abort.abort());
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let text = '';
      const sources: { title: string; url: string }[] = [];
      let lastSave = Date.now();
      const send = (event: unknown) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // The client has gone; generation stops through the abort signal.
        }
      };
      // The provider and provider model ID follow the deployment that answered.
      const save = (patch: Record<string, unknown>) =>
        admin
          .from('messages')
          .update({ content: text, sources, provider: outcome.deployment.connection.id, model: outcome.deployment.providerModelId, ...patch })
          .eq('id', reply.id);

      const started = Date.now();
      let usage: { inputTokens?: number; outputTokens?: number } = {};
      const record = (status: 'ok' | 'error' | 'stopped', error?: string) =>
        recordAiEvent({
          userId: profile.id,
          workspaceId: conversation.workspace_id,
          conversationId: id,
          kind: 'chat',
          provider: outcome.deployment.connection.id,
          model: outcome.deployment.providerModelId,
          modelRef: model.id,
          selection: routing,
          routeId: outcome.deployment.routeId,
          providerKind: outcome.deployment.kind,
          deploymentFallback: outcome.fallback,
          attempts: outcome.attempts,
          status,
          ...usage,
          characters: text.length,
          latencyMs: Date.now() - started,
          error,
          costs: { input: model.input_cost_per_mtok, output: model.output_cost_per_mtok },
        });

      send({ type: 'start', id: reply.id, model: model.display_name, routing });
      try {
        for await (const event of streamChat(
          deployments,
          {
            system,
            messages,
            attachments: attachments.length ? attachments : undefined,
            webSearch: conversation.mode === 'research' && caps.webSearch,
            signal: abort.signal,
          },
          { failover: resolved.failover, outcome },
        )) {
          if (event.type === 'usage') {
            usage = { inputTokens: event.inputTokens, outputTokens: event.outputTokens };
          } else if (event.type === 'text') {
            text += event.text;
            send(event);
          } else if (event.type === 'source' && /^https?:\/\//.test(event.url) && sources.length < 30) {
            sources.push({ title: event.title.slice(0, 200), url: event.url.slice(0, 2000) });
            send(event);
          }
          if (Date.now() - lastSave > 1500) {
            lastSave = Date.now();
            await save({});
          }
        }
        const status = abort.signal.aborted ? 'stopped' : 'complete';
        await save({ status });
        send({ type: 'done', status });
        await record(status === 'stopped' ? 'stopped' : 'ok');
      } catch (e) {
        const message = e instanceof AiProviderError ? e.message : 'The AI provider didn’t respond. Try again.';
        if (!(e instanceof AiProviderError)) console.error('[ai] stream failed:', e);
        await save({ status: abort.signal.aborted ? 'stopped' : 'error', error: message.slice(0, 500) });
        send({ type: 'error', message });
        await record(abort.signal.aborted ? 'stopped' : 'error', message);
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Accel-Buffering': 'no' },
  });
}
