import { cookies } from 'next/headers';
import { requireWorkspace } from '@/server/auth/session';
import { aiStatus } from '@/server/ai/provider';
import { listConversations } from '@/features/intelligence/queries';
import { Shell } from '@/features/workspace/Shell';

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { supabase, profile, workspace, role, workspaces } = await requireWorkspace();
  const [recent, jar] = await Promise.all([listConversations(supabase, workspace.id, { limit: 8 }), cookies()]);
  const ai = aiStatus();
  return (
    <Shell
      user={{ name: profile.full_name, email: profile.email, isAdmin: profile.platform_role === 'admin' }}
      workspace={{ id: workspace.id, name: workspace.name, role }}
      workspaces={workspaces}
      recent={recent.map((c) => ({ id: c.id, title: c.title, mode: c.mode, saved: c.saved }))}
      ai={{ connected: ai.connected, label: ai.label, isTest: ai.isTest, capabilities: ai.capabilities }}
      initialRail={jar.get('dz_rail')?.value === '1'}
    >
      {children}
    </Shell>
  );
}
