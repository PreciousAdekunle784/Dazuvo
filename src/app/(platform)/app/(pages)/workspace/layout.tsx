import { requireWorkspace } from '@/server/auth/session';
import { PageHead } from '@/ui/Feedback';
import { ConsoleNav, type ConsoleGroup } from '@/features/account/ConsoleNav';

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { workspace } = await requireWorkspace();
  const groups: ConsoleGroup[] = [
    {
      label: 'Workspace',
      items: [
        { href: '/app/workspace/overview', label: 'Overview' },
        { href: '/app/workspace/members', label: 'Members' },
      ],
    },
    {
      label: 'Developers',
      items: [{ href: '/app/workspace/api', label: 'API keys' }],
    },
  ];
  return (
    <>
      <PageHead eyebrow="Workspace" title={workspace.name}>
        The shared space for your team: its people, Business Brain, projects and files.
      </PageHead>
      <div className="console">
        <ConsoleNav label="Workspace sections" groups={groups} />
        <div className="console__body">{children}</div>
      </div>
    </>
  );
}
