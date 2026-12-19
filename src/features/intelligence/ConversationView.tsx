'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useShell } from '@/features/workspace/Shell';
import { IconCheck, IconCopy, IconDocument, IconExpand, IconPanelRight, IconRetry } from '@/ui/Icons';
import { formatBytes } from '@/lib/files';
import { Composer } from './Composer';
import { ContextPanel } from './ContextPanel';
import { ConversationHeader } from './ConversationHeader';
import { DocumentView } from './DocumentView';
import { Markdown, isDocument } from './Markdown';
import { refused } from '@/features/usage/refused';
import { sendMessageAction, setConversationModelAction, setUseBrainAction } from './actions';
import { DazuvoMark, type MarkState } from '@/ui/DazuvoMark';
import { routingLabel } from '@/lib/ai';
import { announceLimit, limitFromBody } from '@/lib/usage';
import { VoiceMode } from '@/features/voice/VoiceMode';
import type { ContextSummary } from './context';
import type { ConversationView as Conversation, MessageView } from './queries';

type Props = {
  conversation: Conversation;
  context: ContextSummary;
  projects: { id: string; name: string }[];
};

/** The DAZUVO mark follows a reply's real lifecycle: waiting, writing, done, failed. */
function markFor(m: MessageView): MarkState {
  if (m.status === 'streaming') return m.content ? 'generating' : 'thinking';
  if (m.status === 'error') return 'error';
  return 'idle';
}

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? null : c)), 1600);
    } catch {
      setCopied(null);
    }
  };
  return { copied, copy };
}

export function ConversationView({ conversation, context, projects }: Props) {
  const router = useRouter();
  const { ai, panelOpen, setPanelOpen } = useShell();
  const params = useSearchParams();
  const [messages, setMessages] = useState<MessageView[]>(conversation.messages);
  const [selection, setSelection] = useState(conversation.modelSelection);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceAwaiting, setVoiceAwaiting] = useState(false);

  // Arriving from voice mode on the welcome screen (?voice=1) carries on talking here.
  useEffect(() => {
    if (params.get('voice') === '1' && ai.voice.voiceMode) {
      setVoiceAwaiting(true);
      setVoiceOpen(true);
      router.replace(`/app/c/${conversation.id}`, { scroll: false });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const changeModel = (next: string) => {
    const prev = selection;
    setSelection(next);
    void setConversationModelAction(conversation.id, next).then((r) => {
      if (!r.ok) setSelection(prev);
    });
  };
  const [streaming, setStreaming] = useState(false);
  const [useBrain, setUseBrain] = useState(conversation.useBrain);
  const [docId, setDocId] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const abort = useRef<AbortController | null>(null);
  const started = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const { copied, copy } = useCopy();

  // Take fresh server data whenever we're not in the middle of a reply.
  // A reply the server is still finishing (saving after a stop, say) keeps what this view already shows.
  useEffect(() => {
    if (streaming) return;
    setMessages((prev) =>
      conversation.messages.map((m) => {
        const local = prev.find((p) => p.id === m.id);
        return m.status === 'streaming' && local && local.status !== 'streaming' ? local : m;
      }),
    );
  }, [conversation.messages]); // eslint-disable-line react-hooks/exhaustive-deps

  const scrollToEnd = useCallback((smooth = false) => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  useEffect(() => {
    if (atBottom) scrollToEnd();
  }, [messages, atBottom, scrollToEnd]);

  const patchLast = (fn: (m: MessageView) => MessageView) =>
    setMessages((list) => {
      const copyList = [...list];
      const i = copyList.length - 1;
      if (i >= 0 && copyList[i]!.role === 'assistant') copyList[i] = fn(copyList[i]!);
      return copyList;
    });

  const reply = useCallback(
    async (retryId?: string) => {
      const ctrl = new AbortController();
      abort.current = ctrl;
      setStreaming(true);
      setAtBottom(true);
      setMessages((list) => [
        ...(retryId ? list.filter((m) => m.id !== retryId) : list),
        { id: 'pending', role: 'assistant', content: '', status: 'streaming', error: null, provider: null, modelName: null, routing: null, sources: [], attachments: [], createdAt: new Date().toISOString() },
      ]);
      try {
        const res = await fetch(`/api/conversations/${conversation.id}/reply`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(retryId ? { retry: retryId } : {}),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          const body = (await res.json().catch(() => ({}))) as { message?: string };
          patchLast((m) => ({ ...m, status: 'error', error: body.message ?? 'DAZUVO couldn’t reply just now. Try again.' }));
          const limit = limitFromBody(body);
          if (limit) announceLimit(limit);
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            const ev = JSON.parse(line) as { type: string; id?: string; text?: string; title?: string; url?: string; status?: MessageView['status']; message?: string; model?: string; routing?: string };
            if (ev.type === 'start' && ev.id) patchLast((m) => ({ ...m, id: ev.id!, modelName: ev.model ?? null, routing: ev.routing ?? null }));
            else if (ev.type === 'text') patchLast((m) => ({ ...m, content: m.content + (ev.text ?? '') }));
            else if (ev.type === 'source') patchLast((m) => ({ ...m, sources: [...m.sources, { title: ev.title ?? ev.url!, url: ev.url! }] }));
            else if (ev.type === 'done') patchLast((m) => ({ ...m, status: ev.status ?? 'complete' }));
            else if (ev.type === 'error') patchLast((m) => ({ ...m, status: 'error', error: ev.message ?? 'Something went wrong.' }));
          }
        }
      } catch (e) {
        if ((e as Error).name === 'AbortError') patchLast((m) => ({ ...m, status: 'stopped' }));
        else patchLast((m) => ({ ...m, status: 'error', error: 'The connection dropped. Try again.' }));
      } finally {
        abort.current = null;
        setStreaming(false);
        router.refresh();
        // After a stop the server saves the partial reply a moment later; pick that up too.
        if (ctrl.signal.aborted) setTimeout(() => router.refresh(), 1500);
      }
    },
    [conversation.id, router],
  );

  // A message waiting for a reply (just sent from the welcome screen) is answered on arrival.
  useEffect(() => {
    if (started.current || !ai.connected) return;
    const last = conversation.messages.at(-1);
    if (last?.role !== 'user') return;
    // Deferred so a mount that is immediately undone (React's development double-mount)
    // doesn't start, then cancel, the reply.
    const t = setTimeout(() => {
      if (started.current) return;
      started.current = true;
      void reply();
    }, 0);
    return () => clearTimeout(t);
  }, [ai.connected, conversation.messages, reply]);

  useEffect(() => () => abort.current?.abort(), []);

  async function send(text: string, attachmentIds: string[], fromVoice = false): Promise<true | string> {
    // This view answers its own messages; the arrival check above is only for a message sent elsewhere.
    started.current = true;
    const r = await sendMessageAction({ conversationId: conversation.id, content: text, attachmentIds, useBrain, selection });
    if (!r.ok) return refused(r, { quiet: !fromVoice });
    setMessages((list) => [...list.filter((m) => m.id !== r.messageId), { id: r.messageId, role: 'user', content: text, status: 'complete', error: null, provider: null, modelName: null, routing: null, sources: [], attachments: [], createdAt: new Date().toISOString() }]);
    void reply();
    return true;
  }

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  const doc = messages.find((m) => m.id === docId) ?? null;
  const sources = messages.flatMap((m) => m.sources);
  const files = messages.flatMap((m) => m.attachments);

  return (
    <div className="dz-convo" data-panel={panelOpen ? '' : undefined} data-doc={doc ? '' : undefined}>
      <div className="dz-convo__main">
        <ConversationHeader
          conversation={{ id: conversation.id, title: conversation.title, mode: conversation.mode, saved: conversation.saved, archived: conversation.archived }}
          actions={
            <button type="button" className="dz-icon-btn" onClick={() => setPanelOpen(!panelOpen)} aria-pressed={panelOpen} aria-label={panelOpen ? 'Hide context' : 'Show context'} title="Context">
              <IconPanelRight />
            </button>
          }
        />

        <div
          className="dz-thread"
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
          }}
        >
          <div className="dz-thread__inner">
            {conversation.archived && (
              <p className="dz-thread__note" role="note">
                This conversation is archived. It stays out of Recent until you restore it.
              </p>
            )}
            {messages.map((m) =>
              m.role === 'user' ? (
                <article key={m.id} className="dz-turn dz-turn--you" aria-label="Your message">
                  {m.attachments.length > 0 && (
                    <ul className="dz-attachments dz-attachments--sent" aria-label="Attached files">
                      {m.attachments.map((a) => (
                        <li key={a.id} className="dz-attachment" data-state="ready">
                          <IconDocument className="dz-attachment__icon" />
                          <span className="dz-attachment__text">
                            <span className="dz-ellipsis dz-attachment__name">{a.name}</span>
                            <span className="dz-attachment__meta">{formatBytes(a.size)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="dz-bubble" title={`Sent at ${time(m.createdAt)}`}>
                    {m.content}
                  </p>
                </article>
              ) : (
                <article key={m.id} className="dz-turn dz-turn--ai" aria-label="DAZUVO’s reply" aria-busy={m.status === 'streaming'} data-status={m.status}>
                  <p className="dz-turn__label">
                    <DazuvoMark state={markFor(m)} size={14} />
                    <span className="dz-turn__who">DAZUVO</span>
                    {m.modelName && (
                      <span className="dz-turn__model" title={routingLabel(m.routing) ?? undefined}>
                        {m.modelName}
                        {routingLabel(m.routing) && <> · {routingLabel(m.routing)}</>}
                      </span>
                    )}
                    {m.provider === 'test' && <span className="dz-tag dz-tag--warn">Test provider · not AI</span>}
                  </p>
                  <div className="dz-turn__body">
                    {m.sources.length > 0 && (
                      <ol className="dz-sources" aria-label="Sources">
                        {m.sources.map((s, i) => (
                          <li key={`${s.url}-${i}`}>
                            <a href={s.url} target="_blank" rel="noopener noreferrer nofollow">
                              <span className="dz-sources__n">{i + 1}</span>
                              <span className="dz-ellipsis">{s.title}</span>
                              <span className="dz-sources__host">{hostOf(s.url)}</span>
                            </a>
                          </li>
                        ))}
                      </ol>
                    )}
                    {m.content ? (
                      <div className="dz-prose">
                        <Markdown text={m.content} />
                        {m.status === 'streaming' && <span className="dz-caret" aria-hidden="true" />}
                      </div>
                    ) : m.status === 'streaming' ? (
                      <p className="dz-thinking">{conversation.mode === 'research' ? 'Researching…' : 'Thinking…'}</p>
                    ) : null}
                    {m.status === 'stopped' && <p className="dz-turn__status">{m.content ? 'Stopped. What’s above was kept.' : 'Stopped before DAZUVO replied.'}</p>}
                    {m.status === 'error' && (
                      <p className="dz-turn__status dz-turn__status--error" role="alert">
                        {m.error ?? 'Something went wrong.'}
                      </p>
                    )}
                    {m.status !== 'streaming' && (
                      <div className="dz-actions" role="group" aria-label="Reply actions">
                        {m.content && (
                          <button type="button" className="dz-action dz-action--icon" onClick={() => copy(m.id, m.content)} aria-label={copied === m.id ? 'Copied' : 'Copy'} title={copied === m.id ? 'Copied' : 'Copy'}>
                            {copied === m.id ? <IconCheck /> : <IconCopy />}
                          </button>
                        )}
                        {m.content && isDocument(m.content) && (
                          <button type="button" className="dz-action" onClick={() => setDocId(m.id)}>
                            <IconExpand /> Open as document
                          </button>
                        )}
                        {m.id === lastAssistant?.id && m.id !== 'pending' && ai.connected && !streaming && (
                          <button type="button" className="dz-action dz-action--icon" onClick={() => void reply(m.id)} aria-label="Retry" title="Retry">
                            <IconRetry />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              ),
            )}
            {messages.length === 0 && <p className="dz-thread__note">This conversation has no messages.</p>}
          </div>
        </div>

        {!atBottom && (
          <button type="button" className="dz-jump" onClick={() => (setAtBottom(true), scrollToEnd(true))}>
            Jump to latest
          </button>
        )}

        <div className="dz-dock">
          <Composer
            variant="dock"
            context={context}
            useBrain={useBrain}
            onUseBrainChange={(v) => {
              setUseBrain(v);
              void setUseBrainAction(conversation.id, v);
            }}
            mode={conversation.mode}
            busy={streaming}
            onSend={send}
            onStop={() => abort.current?.abort()}
            selection={selection}
            onSelectionChange={changeModel}
            onVoiceMode={() => {
              setVoiceAwaiting(false);
              setVoiceOpen(true);
            }}
          />
        </div>

        {voiceOpen && (
          <VoiceMode
            turns={messages.map((m) => ({ id: m.id, role: m.role, content: m.content, status: m.status }))}
            streaming={streaming}
            voice={ai.prefs.voiceName}
            speakReplies={ai.prefs.speakReplies}
            autoEnd={ai.prefs.voiceAutoEnd}
            onSend={(text) => send(text, [], true)}
            onInterrupt={() => abort.current?.abort()}
            onClose={() => setVoiceOpen(false)}
            awaitingReply={voiceAwaiting}
          />
        )}
      </div>

      {doc && <DocumentView title={conversation.title} message={doc} onClose={() => setDocId(null)} />}

      <ContextPanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        conversationId={conversation.id}
        context={context}
        useBrain={useBrain}
        project={conversation.project}
        projects={projects}
        files={files}
        sources={sources}
      />
    </div>
  );
}
