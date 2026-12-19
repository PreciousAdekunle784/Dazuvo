import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { SetBlock, SetRow } from '@/ui/Settings';
import { EmptyState } from '@/ui/Feedback';

export const metadata: Metadata = { title: 'Connected apps' };

export default async function ConnectionSettings() {
  const { role } = await requireWorkspace();
  const manager = role === 'owner' || role === 'admin';
  return (
    <>
      <SetBlock id="apps" title="Connected apps" lead="Other services you’ve allowed to use your DAZUVO account.">
        <EmptyState title="No connected apps">DAZUVO doesn’t connect to other apps yet. When it does, they’ll be listed here with what each can see, and you’ll be able to disconnect them.</EmptyState>
      </SetBlock>
      <SetBlock id="api" title="Your own software" lead="To use DAZUVO’s AI from your own code, a workspace owner or admin creates an API key. Keys belong to the workspace and are separate from your sign-in.">
        <SetRow title="API keys" desc={manager ? 'Create, limit and revoke keys for this workspace.' : 'Only workspace owners and admins can see and manage API keys.'}>
          <a className="btn btn--secondary btn--sm" href="/app/workspace/api">
            Open API keys
          </a>
        </SetRow>
      </SetBlock>
    </>
  );
}
