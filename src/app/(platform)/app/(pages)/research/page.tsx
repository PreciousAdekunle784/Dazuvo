import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { loadCatalog } from '@/server/ai/provider';
import { capabilitiesFor, AUTO } from '@/lib/ai';
import { EmptyState, PageHead } from '@/ui/Feedback';
import { relativeTime } from '@/lib/format';
import { listConversations } from '@/features/intelligence/queries';
import { ConversationList } from '@/features/intelligence/ConversationList';

export const metadata: Metadata = { title: 'Research' };

export default async function ResearchPage() {
  const { supabase, workspace, profile } = await requireWorkspace();
  const ai = await loadCatalog(supabase, profile);
  const rows = await listConversations(supabase, workspace.id, { mode: 'research', limit: 100 });
  const canResearch = ai.connected && capabilitiesFor(ai, AUTO).webSearch;

  return (
    <>
      <PageHead
        eyebrow="Workspace"
        title="Research"
        actions={
          canResearch ? (
            <a className="btn btn--primary" href="/app?mode=research">
              New research
            </a>
          ) : undefined
        }
      >
        Research looks beyond your Business Brain: markets, competitors and audiences on the web, with every source listed beside the findings.
      </PageHead>
      <div className="stack-lg">
        {!canResearch && (
          <div className="dz-callout" role="note">
            <p className="dz-callout__title">Research isn’t available yet</p>
            <p>
              {ai.connected
                ? 'The AI connected to this workspace can’t search the web, so research conversations can’t be started.'
                : 'Research needs an AI provider that can search the web. None is connected yet, so nothing here searches or answers.'}{' '}
              Until then, keep what you already know in the{' '}
              <a className="link" href="/app/brain?tab=knowledge">
                Business Brain’s knowledge
              </a>
              , or plan the research as a{' '}
              <a className="link" href="/app/projects?new=1&module=strategy&name=Competitor%20research">
                project
              </a>
              .
            </p>
          </div>
        )}
        {rows.length === 0 ? (
          <EmptyState title="No research yet">{canResearch ? 'Start a research conversation and its sources will be kept here with it.' : 'Research conversations will be listed here.'}</EmptyState>
        ) : (
          <ConversationList rows={rows.map((c) => ({ ...c, when: relativeTime(c.lastMessageAt) }))} />
        )}
      </div>
    </>
  );
}
