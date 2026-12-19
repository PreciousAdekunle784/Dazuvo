import { type NextRequest } from 'next/server';
import { hasFeature, loadEntitlements, lockedFeatureMessage } from '@/server/billing/entitlements';
import { getSession } from '@/server/auth/session';
import { createAdminClient } from '@/server/supabase/admin';
import { AiProviderError, resolveModel, capabilitiesOf, type AiAttachment, type AiMessage } from '@/server/ai/provider';
import { replyStyleBlock } from '@/lib/replyStyle';
import { DAZUVO_SYSTEM, businessContextBlock, runText, systemPrompt } from '@/server/ai/text';
import { checkWorkspaceQuota } from '@/server/ai/usage';
import { consume } from '@/server/security/rateLimit';
import { chatEstimate, releaseCredits, reserveCredits } from '@/server/billing/credits';
import { randomUUID } from 'node:crypto';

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
 *
 * Generation, routing and the request log go through Core (runText), the
 * same path the developer API uses.
 */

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

  // What the workspace's plan includes, decided on the server.
  const plan = await loadEntitlements(admin, conversation.workspace_id);
  if (!plan) return json({ error: 'plan_unavailable', message: 'DAZUVO couldn’t check this workspace’s plan just now. Try again.' }, 503);

  // Pick the model before changing anything, so a refusal leaves the conversation as it was.
  const turn = (retryId ? rows.at(-2) : rows.at(-1)) ?? null;
  const attachedFiles = turn?.role === 'user' ? (turn.message_attachments ?? []) : [];
  if (attachedFiles.length && !hasFeature(plan, 'file_understanding')) return json({ error: 'not_in_plan', message: lockedFeatureMessage('file_understanding') }, 403);
  if (conversation.mode === 'research' && !hasFeature(plan, 'web_research')) return json({ error: 'not_in_plan', message: lockedFeatureMessage('web_research') }, 403);
  const resolved = await resolveModel(supabase, {
    selection: conversation.model_selection,
    prompt: turn?.content ?? '',
    needs: { attachments: attachedFiles.length > 0, webSearch: conversation.mode === 'research' },
    entitled: plan.models,
  });
  if (!resolved.ok) {
    const status = resolved.code === 'no_model' ? 503 : resolved.code === 'not_in_plan' ? 403 : 409;
    return json({ error: resolved.code === 'no_model' ? 'not_configured' : resolved.code, message: resolved.message }, status);
  }
  const { model, deployments, routing } = resolved;
  const caps = capabilitiesOf(model, deployments);
  // The workspace's monthly limits, when an administrator set any.
  const quota = await checkWorkspaceQuota(admin, conversation.workspace_id);
  if (!quota.ok) return json({ error: 'quota_exceeded', message: quota.message }, 429);

  if (retryId) {
    const last = rows.at(-1);
    if (!last || last.id !== retryId || last.role !== 'assistant') return json({ error: 'not_retryable', message: 'Only the latest reply can be retried.' }, 409);
    if (!(await consume('ai', profile.id))) return json({ error: 'rate_limited', message: 'You’re going very quickly. Wait a minute, then try again.' }, 429);
    // Removed once the credits are held, so a refusal leaves the reply in place.
    rows = rows.slice(0, -1);
  }

  const lastTurn = rows.at(-1);
  if (!lastTurn || lastTurn.role !== 'user') return json({ error: 'nothing_to_answer', message: 'There’s no message waiting for a reply.' }, 409);

  // Business Brain context, read under the caller's RLS.
  let brain: string | null = null;
  if (conversation.use_brain && hasFeature(plan, 'business_brain')) {
    try {
      brain = await businessContextBlock(supabase, conversation.workspace_id);
    } catch {
      // The conversation continues without context rather than failing.
    }
  }
  const system = systemPrompt(DAZUVO_SYSTEM, replyStyleBlock(profile.response_style, profile.response_length), brain);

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

  // Hold the credits this reply is expected to cost; settled with what it used when it ends.
  const requestId = randomUUID();
  const hold = await reserveCredits(admin, {
    workspaceId: conversation.workspace_id,
    userId: profile.id,
    modelId: model.id,
    kind: 'chat',
    estimate: chatEstimate(system.length + messages.reduce((n, m) => n + m.content.length, 0), { images: attachments.length }),
    requestId,
  });
  if (!hold.ok) return json({ error: hold.code, reason: hold.reason, message: hold.message, resets_at: hold.resetsAt }, hold.status);
  const reservationId = hold.reservationId;
  if (retryId) await admin.from('messages').delete().eq('id', retryId);

  const abort = new AbortController();
  req.signal.addEventListener('abort', () => abort.abort());
  const run = runText(
    resolved,
    {
      system,
      messages,
      attachments: attachments.length ? attachments : undefined,
      webSearch: conversation.mode === 'research' && caps.webSearch,
      signal: abort.signal,
    },
    { userId: profile.id, workspaceId: conversation.workspace_id, conversationId: id, businessContext: brain !== null, requestId, reservationId },
  );
  // Updated as deployments are tried; it says which server actually answered.
  const { outcome } = run;

  const { data: reply, error: insertError } = await admin
    .from('messages')
    .insert({ conversation_id: id, role: 'assistant', status: 'streaming', provider: outcome.deployment.connection.id, model: outcome.deployment.providerModelId, model_ref: model.id, routing })
    .select('id')
    .single();
  // The database allows one streaming reply per conversation, which settles simultaneous requests.
  if (insertError || !reply) {
    if (reservationId) await releaseCredits(admin, reservationId);
    if (insertError?.code === '23505') return json({ error: 'busy', message: 'DAZUVO is already replying in this conversation.' }, 409);
    return json({ error: 'server_error', message: 'The reply couldn’t be started.' }, 500);
  }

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

      send({ type: 'start', id: reply.id, model: model.display_name, routing });
      try {
        for await (const event of run.events) {
          if (event.type === 'text') {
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
        // A stream that ends without any text is a failure, not a blank "complete" reply.
        if (!abort.signal.aborted && !text.trim()) throw new AiProviderError('The model sent back an empty reply. Try again, or choose another model.', 'failed');
        const status = abort.signal.aborted ? 'stopped' : 'complete';
        await save({ status });
        send({ type: 'done', status });
        await run.record(status === 'stopped' ? 'stopped' : 'ok');
      } catch (e) {
        const message = e instanceof AiProviderError ? e.message : 'The AI provider didn’t respond. Try again.';
        if (!(e instanceof AiProviderError)) console.error('[ai] stream failed:', e);
        await save({ status: abort.signal.aborted ? 'stopped' : 'error', error: message.slice(0, 500) });
        send({ type: 'error', message });
        await run.record(abort.signal.aborted ? 'stopped' : 'error', { error: message });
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
