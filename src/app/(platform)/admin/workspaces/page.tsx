import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { EmptyState, PageHead } from '@/ui/Feedback';
import { shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Workspaces' };

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

export default async function AdminWorkspaces({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  const q = (sp.q ?? '').trim().slice(0, 80);
  let query = supabase
    .from('workspaces')
    .select('id, name, plan, created_at, workspace_members(role, profile:profiles(id, full_name, email))', { count: 'exact' })
    .order('created_at', { ascending: false })
    .limit(200);
  if (q) query = query.ilike('name', `%${escapeLike(q)}%`);
  const { data, count } = await query;

  return (
    <>
      <PageHead eyebrow="Platform admin" title="Workspaces">
        Ownership and membership across the platform. Workspace content (Business Brain, projects, files) isn’t shown here.
      </PageHead>
      <div className="stack-lg">
        <form className="row" role="search" style={{ gap: 8 }} action="/admin/workspaces">
          <label className="sr-only" htmlFor="ws-q">
            Search workspaces
          </label>
          <input id="ws-q" name="q" className="input" defaultValue={q} placeholder="Workspace name" style={{ width: 260 }} />
          <button className="btn btn--secondary" type="submit">
            Search
          </button>
        </form>
        {data && data.length > 0 ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Workspace</th>
                  <th scope="col">Owner</th>
                  <th scope="col">Members</th>
                  <th scope="col">Created</th>
                </tr>
              </thead>
              <tbody>
                {data.map((w) => {
                  const members = (w.workspace_members ?? []) as { role: string; profile: { id: string; full_name: string; email: string } | null }[];
                  const owner = members.find((m) => m.role === 'owner')?.profile;
                  return (
                    <tr key={w.id}>
                      <td>
                        <a className="cell-strong link" href={`/admin/workspaces/${w.id}`}>
                          {w.name}
                        </a>
                      </td>
                      <td>
                        {owner ? (
                          <a className="link" href={`/admin/users/${owner.id}`}>
                            {owner.full_name || owner.email}
                          </a>
                        ) : (
                          <span className="faint">No owner</span>
                        )}
                      </td>
                      <td className="mono">{members.length}</td>
                      <td className="muted">{shortDate(w.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title={q ? `No workspaces match “${q}”` : 'No workspaces yet'} />
        )}
        <p className="small faint">{(count ?? 0).toLocaleString('en-GB')} workspaces</p>
      </div>
    </>
  );
}
