import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { SetBlock, SetRow } from '@/ui/Settings';

export const metadata: Metadata = { title: 'Privacy & data' };

export default async function PrivacySettings() {
  await requireWorkspace();
  return (
    <>
      <SetBlock id="yours" title="Your data" lead="What DAZUVO keeps about you, and how to take it with you.">
        <SetRow title="Download your data" desc="Your profile, preferences, workspace memberships, your conversations with every message, details of files you uploaded and your security history, as one JSON file.">
          <a className="btn btn--secondary" href="/api/account/export" download data-testid="privacy-export">
            Download my data
          </a>
        </SetRow>
        <SetRow title="Conversations" desc="Your conversations are private to you, even inside a shared workspace. Delete one from its menu in the sidebar; it’s removed straight away, with its messages." />
        <SetRow title="Profile picture" desc="Stored privately and shown only to you, people in your workspaces and DAZUVO administrators. Change or remove it on your profile.">
          <a className="btn btn--quiet btn--sm" href="/app/profile#personal">
            Open profile
          </a>
        </SetRow>
      </SetBlock>
      <SetBlock id="workspace-data" title="Workspace data" lead="The Business Brain, projects and files belong to the workspace, not to one person. Owners and admins manage them, and they stay with the workspace if you leave." >
        <SetRow title="Leaving a workspace" desc="You lose access to your conversations in it, so download your data first if you want a copy. Work you added to the workspace stays with it.">
          <a className="btn btn--quiet btn--sm" href="/app/workspace/overview">
            Your workspaces
          </a>
        </SetRow>
      </SetBlock>
      <SetBlock id="ai-data" title="AI requests" lead="Messages are sent to the AI model shown on each reply to produce it. DAZUVO records which model answered and how much it used, for your plan’s allowance; provider keys never reach your browser." >
        <SetRow title="Business Brain in replies" desc="Choose whether new conversations use your workspace’s Business Brain by default.">
          <a className="btn btn--quiet btn--sm" href="/app/settings/ai">
            AI preferences
          </a>
        </SetRow>
      </SetBlock>
      <SetBlock id="delete" title="Delete your account" lead="Permanent. You’ll be asked for your password, and to hand over any workspace other people use first.">
        <SetRow title="Delete account" desc="Deletes your profile, preferences, conversations and the workspaces only you belong to.">
          <a className="btn btn--danger btn--sm" href="/app/profile#delete">
            Go to account deletion
          </a>
        </SetRow>
      </SetBlock>
    </>
  );
}
