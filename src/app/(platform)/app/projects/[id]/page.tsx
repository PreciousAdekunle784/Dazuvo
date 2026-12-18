import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireWorkspace } from '@/server/auth/session';
import { EmptyState, Notice, StatusPill } from '@/ui/Feedback';
import { ProjectForm } from '@/features/projects/ProjectForm';
import { deleteProjectAction, setProjectMemberAction } from '@/features/projects/actions';
import { Uploader } from '@/features/assets/Uploader';
import { FileLink } from '@/features/assets/FileLink';
import { formatBytes } from '@/lib/files';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { describeActivity, firstName, relativeTime, shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Project' };

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data: project } = await supabase.from('projects').select('*').eq('id', id).eq('workspace_id', workspace.id).maybeSingle();
  if (!project) notFound();

  const [{ data: files }, { data: people }, { data: members }, { data: activity }] = await Promise.all([
    supabase.from('assets').select('id, file_name, size_bytes, created_at').eq('project_id', id).eq('status', 'ready').order('created_at', { ascending: false }),
    supabase.from('project_members').select('user_id, role, profile:profiles(full_name, email)').eq('project_id', id),
    supabase.from('workspace_members').select('user_id, profile:profiles(full_name, email)').eq('workspace_id', workspace.id),
    supabase.from('audit_logs').select('id, action, created_at, metadata, actor:profiles(full_name, email)').eq('scope', 'workspace').eq('workspace_id', workspace.id).eq('target_id', id).order('created_at', { ascending: false }).limit(8),
  ]);
  const assigned = new Set((people ?? []).map((p) => p.user_id));
  const unassigned = (members ?? []).filter((m) => !assigned.has(m.user_id));

  return (
    <>
      <header className="page-head">
        <div className="page-head__text">
          <p className="eyebrow">
            <a href="/app/projects" className="link">
              Projects
            </a>{' '}
            / {project.name}
          </p>
          <h1 className="display-2">{project.name}</h1>
          <p className="row muted small">
            <StatusPill status={project.status} />
            {project.due_on && <span>Due {shortDate(project.due_on)}</span>}
            <span>Updated {relativeTime(project.updated_at)}</span>
          </p>
        </div>
      </header>
      {sp.error && (
        <div style={{ marginBottom: 24 }}>
          <Notice tone="error">Only the person who created this project, or a workspace owner or admin, can delete it.</Notice>
        </div>
      )}
      <div className="cols">
        <div className="stack-lg">
          <section className="section" aria-labelledby="details">
            <div className="section__head">
              <h2 className="eyebrow" id="details">
                Details
              </h2>
            </div>
            <ProjectForm project={project} />
          </section>
          <section className="section" aria-labelledby="files">
            <div className="section__head">
              <h2 className="eyebrow" id="files">
                Files
              </h2>
              <span className="mono">{files?.length ?? 0}</span>
            </div>
            {(files?.length ?? 0) === 0 ? (
              <p className="small muted">No files on this project yet.</p>
            ) : (
              <ul className="ledger" role="list">
                {files!.map((f) => (
                  <li key={f.id}>
                    <div className="ledger__main">
                      <span className="ledger__title">{f.file_name}</span>
                      <span className="ledger__meta">
                        {formatBytes(f.size_bytes)} · {relativeTime(f.created_at)}
                      </span>
                    </div>
                    <FileLink assetId={f.id} />
                  </li>
                ))}
              </ul>
            )}
            <Uploader kind="project_file" projectId={project.id} label="Add files" multiple />
          </section>
        </div>
        <aside className="stack-lg">
          <section className="section" aria-labelledby="people">
            <div className="section__head">
              <h2 className="eyebrow" id="people">
                People
              </h2>
            </div>
            <ul className="ledger" role="list">
              {(people ?? []).map((p) => {
                const prof = p.profile as { full_name: string; email: string } | null;
                return (
                  <li key={p.user_id}>
                    <div className="ledger__main">
                      <span className="ledger__title">{prof?.full_name || prof?.email}</span>
                      <span className="ledger__meta">{p.role === 'lead' ? 'Lead' : 'Contributor'}</span>
                    </div>
                    <form action={setProjectMemberAction}>
                      <input type="hidden" name="projectId" value={project.id} />
                      <input type="hidden" name="userId" value={p.user_id} />
                      <input type="hidden" name="op" value="remove" />
                      <button className="btn btn--quiet btn--sm" type="submit">
                        Remove
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
            {unassigned.length > 0 && (
              <form action={setProjectMemberAction} className="row">
                <input type="hidden" name="projectId" value={project.id} />
                <label className="sr-only" htmlFor="add-person">
                  Add a teammate
                </label>
                <select id="add-person" name="userId" className="select" style={{ flex: 1, minWidth: 0 }}>
                  {unassigned.map((m) => {
                    const prof = m.profile as { full_name: string; email: string } | null;
                    return (
                      <option key={m.user_id} value={m.user_id}>
                        {prof?.full_name || prof?.email}
                      </option>
                    );
                  })}
                </select>
                <button className="btn btn--secondary" type="submit">
                  Add
                </button>
              </form>
            )}
          </section>
          <section className="section" aria-labelledby="history">
            <div className="section__head">
              <h2 className="eyebrow" id="history">
                History
              </h2>
            </div>
            {(activity?.length ?? 0) === 0 ? (
              <EmptyState title="No history yet" />
            ) : (
              <ul className="ledger activity" role="list">
                {activity!.map((a) => {
                  const actor = a.actor as { full_name: string; email: string } | null;
                  return (
                    <li key={a.id}>
                      <p className="ledger__main">
                        <strong>{actor ? firstName(actor.full_name, actor.email) : 'Someone'}</strong> {describeActivity(a.action, (a.metadata as { label?: string })?.label)}
                      </p>
                      <span className="ledger__meta">{relativeTime(a.created_at)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <form action={deleteProjectAction}>
            <input type="hidden" name="id" value={project.id} />
            <ConfirmButton message={`Delete “${project.name}” and its files? This can’t be undone.`}>Delete project</ConfirmButton>
          </form>
        </aside>
      </div>
    </>
  );
}
