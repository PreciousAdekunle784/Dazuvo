import { requireWorkspace } from '@/server/auth/session';
import { Shell } from '@/features/workspace/Shell';

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { profile, workspace, role, workspaces } = await requireWorkspace();
  return (
    <Shell
      user={{ name: profile.full_name, email: profile.email, isAdmin: profile.platform_role === 'admin' }}
      workspace={{ id: workspace.id, name: workspace.name, role }}
      workspaces={workspaces}
    >
      {children}
    </Shell>
  );
}
