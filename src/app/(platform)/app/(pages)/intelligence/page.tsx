import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { EmptyState, Notice, PageHead } from '@/ui/Feedback';
import { relativeTime } from '@/lib/format';
import { listConversations, searchConversations } from '@/features/intelligence/queries';
import { ConversationList } from '@/features/intelligence/ConversationList';

export const metadata: Metadata = { title: 'Conversations' };

type Filter = 'recent' | 'saved' | 'archived';

export default async function IntelligencePage({ searchParams }: { searchParams: Promise<{ filter?: string; q?: string; deleted?: string }> }) {
  const sp = await searchParams;
  const filter: Filter = sp.filter === 'saved' || sp.filter === 'archived' ? sp.filter : 'recent';
  const q = sp.q?.trim().slice(0, 100) ?? '';
  const { supabase, workspace } = await requireWorkspace();
  const rows = q ? await searchConversations(supabase, workspace.id, q, 50) : await listConversations(supabase, workspace.id, { filter, limit: 100 });

  return (
    <>
      <PageHead
        eyebrow="Intelligence"
        title="Conversations"
        actions={
          <a className="btn btn--primary" href="/app">
            New conversation
          </a>
        }
      >
        Your conversations in {workspace.name}. They’re private to you; teammates see their own.
      </PageHead>
      <div className="stack-lg">
        {sp.deleted && <Notice tone="success" title="Conversation deleted." />}
        <div className="dz-toolbar">
          <nav className="tabs" aria-label="Filter conversations">
            {(['recent', 'saved', 'archived'] as const).map((f) => (
              <a key={f} href={f === 'recent' ? '/app/intelligence' : `/app/intelligence?filter=${f}`} aria-current={!q && filter === f ? 'page' : undefined}>
                {f === 'recent' ? 'Recent' : f === 'saved' ? 'Saved' : 'Archived'}
              </a>
            ))}
          </nav>
          <form className="dz-search" role="search" action="/app/intelligence">
            <label htmlFor="conv-q" className="sr-only">
              Search conversations
            </label>
            <input id="conv-q" name="q" className="input" type="search" defaultValue={q} placeholder="Search titles and messages" maxLength={100} />
          </form>
        </div>
        {q && (
          <p className="small muted">
            {rows.length === 0 ? 'No conversations match' : `${rows.length} conversation${rows.length === 1 ? '' : 's'} match`} “{q}”.{' '}
            <a className="link" href="/app/intelligence">
              Clear search
            </a>
          </p>
        )}
        {rows.length === 0 && !q ? (
          <EmptyState
            title={filter === 'saved' ? 'Nothing saved yet' : filter === 'archived' ? 'Nothing archived' : 'No conversations yet'}
            action={
              filter === 'recent' ? (
                <a className="btn btn--secondary" href="/app">
                  Start a conversation
                </a>
              ) : undefined
            }
          >
            {filter === 'saved' ? 'Save a conversation with its star to keep it here.' : filter === 'archived' ? 'Archived conversations stay out of Recent until you restore them.' : 'Conversations you start appear here, newest first.'}
          </EmptyState>
        ) : (
          rows.length > 0 && <ConversationList rows={rows.map((c) => ({ ...c, when: relativeTime(c.lastMessageAt) }))} />
        )}
      </div>
    </>
  );
}
