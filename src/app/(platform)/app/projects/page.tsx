import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { EmptyState, Notice, PageHead, StatusPill } from '@/ui/Feedback';
import { NewProjectPanel, MODULE_OPTIONS } from '@/features/projects/ProjectForm';
import { IconPlus } from '@/ui/Icons';
import { relativeTime, shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Projects' };

const FILTERS = [
  { key: 'open', label: 'Open', statuses: ['planned', 'active', 'on_hold'] },
  { key: 'completed', label: 'Completed', statuses: ['completed'] },
  { key: 'archived', label: 'Archived', statuses: ['archived'] },
];

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.view) ?? FILTERS[0]!;
  const { supabase, workspace } = await requireWorkspace();
  const [{ data: projects }, { data: all }] = await Promise.all([
    supabase.from('projects').select('id, name, status, module, due_on, updated_at, project_members(user_id)').eq('workspace_id', workspace.id).in('status', filter.statuses).order('updated_at', { ascending: false }),
    supabase.from('projects').select('status').eq('workspace_id', workspace.id),
  ]);
  const count = (statuses: string[]) => (all ?? []).filter((p) => statuses.includes(p.status)).length;

  return (
    <>
      <PageHead
        eyebrow="Management"
        title="Projects"
        actions={
          <a className="btn btn--primary" href="/app/projects?new=1">
            <IconPlus /> New project
          </a>
        }
      >
        Track pieces of marketing work with their status, files and the people on them.
      </PageHead>
      <div className="stack-lg">
        {sp.deleted && <Notice>Project deleted.</Notice>}
        <NewProjectPanel open={sp.new === '1'} defaultName={sp.name} defaultModule={sp.module} />
        <nav className="tabs" aria-label="Project filters">
          {FILTERS.map((f) => (
            <a key={f.key} href={`/app/projects?view=${f.key}`} aria-current={f.key === filter.key ? 'page' : undefined}>
              {f.label} <span className="count">{count(f.statuses)}</span>
            </a>
          ))}
        </nav>
        {(projects?.length ?? 0) === 0 ? (
          <EmptyState
            title={filter.key === 'open' ? 'No open projects' : `No ${filter.label.toLowerCase()} projects`}
            action={
              filter.key === 'open' ? (
                <a className="btn btn--secondary btn--sm" href="/app/projects?new=1">
                  <IconPlus /> New project
                </a>
              ) : undefined
            }
          >
            {filter.key === 'open' ? 'Create one for a launch, a campaign, or any work you want to keep in one place.' : 'Projects move here when their status changes.'}
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Project</th>
                  <th scope="col">Status</th>
                  <th scope="col">Area</th>
                  <th scope="col">Due</th>
                  <th scope="col" className="num">
                    People
                  </th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {projects!.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <a className="cell-strong" href={`/app/projects/${p.id}`}>
                        {p.name}
                      </a>
                    </td>
                    <td>
                      <StatusPill status={p.status} />
                    </td>
                    <td className="muted">{MODULE_OPTIONS.find((m) => m.value === p.module)?.label ?? 'General'}</td>
                    <td className="muted">{p.due_on ? shortDate(p.due_on) : '—'}</td>
                    <td className="num muted">{p.project_members.length}</td>
                    <td className="muted">{relativeTime(p.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
