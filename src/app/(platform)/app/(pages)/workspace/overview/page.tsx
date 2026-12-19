import type { Metadata } from 'next';
import { requireWorkspace, canManageWorkspace } from '@/server/auth/session';
import { Avatar, SetBlock, SetRow } from '@/ui/Settings';
import { CreateWorkspaceForm, RenameWorkspaceForm } from '@/features/settings/Forms';
import { shortDate } from '@/lib/format';
import { loadPlan } from '@/features/settings/loaders';
import { switchWorkspaceAction } from '@/features/workspace/actions';

export const metadata: Metadata = { title: 'Workspace overview' };

const ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', billing: 'Billing manager' };

export default async function WorkspaceOverview() {
  const { supabase, workspace, role, workspaces } = await requireWorkspace();
  const manage = canManageWorkspace(role);
  const [plan, { data: members }] = await Promise.all([
    loadPlan(supabase, workspace.id),
    supabase.from('workspace_members').select('user_id, role, profile:profiles(full_name, display_name, email)').eq('workspace_id', workspace.id),
  ]);
  const owner = (members ?? []).find((m) => m.role === 'owner');
  const ownerProfile = owner?.profile as { full_name: string; display_name: string | null; email: string } | null;

  return (
    <>
      <header className="identity" data-testid="workspace-identity">
        <Avatar name={workspace.name} size={72} square />
        <div className="identity__text">
          <h2 className="identity__name">{workspace.name}</h2>
          <p className="identity__meta">
            <span>Your role: {ROLE[role] ?? role}</span>
            <span>
              {members?.length ?? 0} member{members?.length === 1 ? '' : 's'}
            </span>
            {plan && <span className="pill pill--plain">{plan.name}</span>}
          </p>
        </div>
      </header>

      <SetBlock id="details" title="Details">
        <SetRow title="Workspace identifier" desc="Used by DAZUVO support to find this workspace.">
          <p className="set-row__value mono" data-testid="workspace-slug">
            {workspace.slug}
          </p>
        </SetRow>
        <SetRow title="Owner">
          <p className="set-row__value">{ownerProfile ? ownerProfile.display_name || ownerProfile.full_name || ownerProfile.email : '—'}</p>
        </SetRow>
        <SetRow title="Members">
          <p className="set-row__value">
            {members?.length ?? 0} · <a href="/app/workspace/members">Manage members</a>
          </p>
        </SetRow>
        <SetRow title="Created">
          <p className="set-row__value">{shortDate(workspace.created_at)}</p>
        </SetRow>
        <SetRow title="Plan">
          <p className="set-row__value">
            {plan?.name ?? '—'} · <a href="/app/settings/billing">Usage & billing</a>
          </p>
        </SetRow>
        <SetRow title="Status">
          <p className="set-row__value">
            <span className="pill pill--active">Active</span>
          </p>
        </SetRow>
      </SetBlock>

      <SetBlock id="identity" title="Name" lead={manage ? 'Shown in the workspace switcher and to everyone in the workspace.' : 'Only owners and admins can change the workspace’s details.'}>
        {manage ? (
          <div style={{ paddingTop: 20 }}>
            <RenameWorkspaceForm name={workspace.name} />
          </div>
        ) : (
          <SetRow title="Workspace name">
            <p className="set-row__value">{workspace.name}</p>
          </SetRow>
        )}
      </SetBlock>

      <SetBlock id="all" title="Your workspaces" aside={<span className="mono">{workspaces.length}</span>}>
        <ul className="ledger" role="list">
          {workspaces.map((w) => (
            <li key={w.id}>
              <Avatar name={w.name} size={28} square />
              <div className="ledger__main">
                <span className="ledger__title">{w.name}</span>
                <span className="ledger__meta">{ROLE[w.role] ?? w.role}</span>
              </div>
              {w.id === workspace.id ? (
                <span className="pill pill--active">Current</span>
              ) : (
                <form action={switchWorkspaceAction}>
                  <input type="hidden" name="workspaceId" value={w.id} />
                  <button className="btn btn--quiet btn--sm" type="submit">
                    Switch
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <div id="new" style={{ paddingTop: 20 }}>
          <CreateWorkspaceForm />
        </div>
      </SetBlock>
    </>
  );
}
