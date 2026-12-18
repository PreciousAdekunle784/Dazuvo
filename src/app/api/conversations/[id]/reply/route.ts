import { type NextRequest } from 'next/server';
import { getSession } from '@/server/auth/session';
import { createAdminClient } from '@/server/supabase/admin';
import { getAiProvider, AiProviderError, type AiAttachment, type AiMessage } from '@/server/ai/provider';
import { getBusinessContext, formatContextForPrompt } from '@/server/context/businessContext';
import { consume } from '@/server/security/rateLimit';

export const maxDuration = 120;

/**
 * Streams DAZUVO's reply to the latest message in a conversation, as
 * newline-delimited JSON events:
 *   {"type":"start","id":"<message id>"}
 *   {"type":"text","text":"…"}      (repeated)
 *   {"type":"source","title":"…","url":"…"}
 *   {"type":"done","status":"complete"|"stopped"} | {"type":"error","message":"…"}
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

  const provider = getAiProvider();
  if (!provider.configured) return json({ error: 'not_configured', message: 'DAZUVO’s AI isn’t connected yet.' }, 503);
  const admin = createAdminClient();
  if (!admin) return json({ error: 'server_config', message: 'The server isn’t fully configured to save replies.' }, 503);

  const body = (await req.json().catch(() => ({}))) as { retry?: string };
  const retryId = typeof body.retry === 'string' && /^[0-9a-f-]{36}$/i.test(body.retry) ? body.retry : null;

  // Under the caller's RLS: only their own conversation is visible.
  const { data: conversation } = await supabase
    .from('conversations')
    .select('id, workspace_id, mode, use_brain')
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
  if (provider.capabilities.attachments) {
    for (const a of lastTurn.message_attachments ?? []) {
      const asset = Array.isArray(a.asset) ? a.asset[0] : a.asset;
      if (!asset) continue;
      const { data: file } = await supabase.storage.from('workspace-files').download(asset.storage_path);
      if (file) attachments.push({ name: asset.file_name, mimeType: asset.mime_type, data: new Uint8Array(await file.arrayBuffer()) });
    }
  }

  const { data: reply, error: insertError } = await admin
    .from('messages')
    .insert({ conversation_id: id, role: 'assistant', status: 'streaming', provider: provider.id, model: provider.model })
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
      const save = (patch: Record<string, unknown>) => admin.from('messages').update({ content: text, sources, ...patch }).eq('id', reply.id);

      send({ type: 'start', id: reply.id });
      try {
        for await (const event of provider.stream({
          system,
          messages,
          attachments: attachments.length ? attachments : undefined,
          webSearch: conversation.mode === 'research' && provider.capabilities.webSearch,
          signal: abort.signal,
        })) {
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
        const status = abort.signal.aborted ? 'stopped' : 'complete';
        await save({ status });
        send({ type: 'done', status });
      } catch (e) {
        const message = e instanceof AiProviderError ? e.message : 'The AI provider didn’t respond. Try again.';
        if (!(e instanceof AiProviderError)) console.error('[ai] stream failed:', e);
        await save({ status: abort.signal.aborted ? 'stopped' : 'error', error: message.slice(0, 500) });
        send({ type: 'error', message });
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
