import 'server-only';
import type { createClient } from '@/server/supabase/server';

type Client = Awaited<ReturnType<typeof createClient>>;

export type ConversationSummary = {
  id: string;
  title: string;
  mode: 'chat' | 'research';
  saved: boolean;
  archived: boolean;
  lastMessageAt: string;
};

export type MessageView = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'complete' | 'streaming' | 'stopped' | 'error';
  error: string | null;
  /** Set on replies: which provider wrote it. 'test' replies are labelled as not AI. */
  provider: string | null;
  /** The model's display name, when it is still in the registry. */
  modelName: string | null;
  /** How the model was chosen: 'chosen', 'auto:fast', 'auto:reasoning:fallback', … */
  routing: string | null;
  sources: { title: string; url: string }[];
  attachments: { id: string; name: string; mimeType: string; size: number }[];
  createdAt: string;
};

export type ConversationView = ConversationSummary & {
  useBrain: boolean;
  /** 'auto' or a registry model id. */
  modelSelection: string;
  project: { id: string; name: string } | null;
  messages: MessageView[];
};

const SUMMARY = 'id, title, mode, saved_at, archived_at, last_message_at';

function summary(r: { id: string; title: string; mode: string; saved_at: string | null; archived_at: string | null; last_message_at: string }): ConversationSummary {
  return {
    id: r.id,
    title: r.title,
    mode: r.mode === 'research' ? 'research' : 'chat',
    saved: Boolean(r.saved_at),
    archived: Boolean(r.archived_at),
    lastMessageAt: r.last_message_at,
  };
}

/** The caller's own conversations in a workspace. RLS limits this to the caller. */
export async function listConversations(
  supabase: Client,
  workspaceId: string,
  opts: { limit?: number; filter?: 'recent' | 'saved' | 'archived'; mode?: 'chat' | 'research' } = {},
): Promise<ConversationSummary[]> {
  let q = supabase.from('conversations').select(SUMMARY).eq('workspace_id', workspaceId);
  if (opts.filter === 'archived') q = q.not('archived_at', 'is', null);
  else q = q.is('archived_at', null);
  if (opts.filter === 'saved') q = q.not('saved_at', 'is', null);
  if (opts.mode) q = q.eq('mode', opts.mode);
  const { data } = await q.order('last_message_at', { ascending: false }).limit(opts.limit ?? 50);
  return (data ?? []).map(summary);
}

export async function getConversation(supabase: Client, workspaceId: string, id: string): Promise<ConversationView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data: c } = await supabase
    .from('conversations')
    .select(`${SUMMARY}, use_brain, model_selection, project:projects(id, name)`)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (!c) return null;
  const { data: rows } = await supabase
    .from('messages')
    .select('id, role, content, status, error, provider, model_ref, routing, sources, created_at, message_attachments(asset:assets(id, file_name, mime_type, size_bytes))')
    .eq('conversation_id', id)
    .order('created_at', { ascending: true })
    .limit(500);
  const project = Array.isArray(c.project) ? c.project[0] : c.project;
  const refs = [...new Set((rows ?? []).map((m) => m.model_ref).filter((r): r is string => !!r))];
  const names = new Map<string, string>();
  if (refs.length) {
    const { data: models } = await supabase.from('ai_models').select('id, display_name').in('id', refs);
    for (const m of models ?? []) names.set(m.id, m.display_name);
  }
  return {
    ...summary(c),
    useBrain: c.use_brain,
    modelSelection: c.model_selection,
    project: project ? { id: project.id, name: project.name } : null,
    messages: (rows ?? []).map((m) => ({
      id: m.id,
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
      status: m.status as MessageView['status'],
      error: m.error,
      provider: m.provider,
      modelName: m.model_ref ? (names.get(m.model_ref) ?? null) : null,
      routing: m.routing,
      sources: Array.isArray(m.sources)
        ? (m.sources as { title?: unknown; url?: unknown }[])
            .filter((s) => typeof s?.url === 'string' && /^https?:\/\//.test(s.url as string))
            .map((s) => ({ title: String(s.title ?? s.url).slice(0, 200), url: String(s.url) }))
        : [],
      attachments: (m.message_attachments ?? [])
        .map((a) => (Array.isArray(a.asset) ? a.asset[0] : a.asset))
        .filter(Boolean)
        .map((a) => ({ id: a!.id, name: a!.file_name, mimeType: a!.mime_type, size: a!.size_bytes })),
      createdAt: m.created_at,
    })),
  };
}

/** Title and message search across the caller's conversations in this workspace. */
export async function searchConversations(supabase: Client, workspaceId: string, query: string, limit = 8): Promise<ConversationSummary[]> {
  const term = query.replace(/[%_\\,()*]/g, ' ').trim().slice(0, 100);
  if (term.length < 2) return [];
  const [byTitle, byMessage] = await Promise.all([
    supabase.from('conversations').select(SUMMARY).eq('workspace_id', workspaceId).ilike('title', `%${term}%`).order('last_message_at', { ascending: false }).limit(limit),
    supabase
      .from('messages')
      .select(`conversation:conversations!inner(${SUMMARY}, workspace_id)`)
      .eq('conversation.workspace_id', workspaceId)
      .ilike('content', `%${term}%`)
      .order('created_at', { ascending: false })
      .limit(limit * 3),
  ]);
  const seen = new Map<string, ConversationSummary>();
  for (const r of byTitle.data ?? []) seen.set(r.id, summary(r));
  for (const m of byMessage.data ?? []) {
    const c = Array.isArray(m.conversation) ? m.conversation[0] : m.conversation;
    if (c && !seen.has(c.id)) seen.set(c.id, summary(c));
  }
  return [...seen.values()].slice(0, limit);
}

export function titleFrom(text: string) {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= 60) return line || 'New conversation';
  const cut = line.slice(0, 60);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 40))}…`;
}
