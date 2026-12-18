import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { EmptyState, PageHead } from '@/ui/Feedback';
import { PLATFORM_ACTION } from '@/features/admin/labels';
import { relativeTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Audit log' };

const PAGE = 100;

export default async function AdminAudit({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  const action = sp.action && Object.hasOwn(PLATFORM_ACTION, sp.action) ? sp.action : '';
  const page = Math.max(1, Math.min(1000, Number.parseInt(sp.page ?? '1', 10) || 1));
  let q = supabase
    .from('audit_logs')
    .select('id, action, created_at, target_type, target_id, metadata, actor:profiles(id, full_name, email)', { count: 'exact' })
    .eq('scope', 'platform')
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (action) q = q.eq('action', action);
  const { data, count } = await q;
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  const href = (p: number) => `/admin/audit?${new URLSearchParams({ ...(action ? { action } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <>
      <PageHead eyebrow="Platform admin" title="Audit log">
        Platform events: registrations, access decisions, admin actions, policy and invitation changes. Entries can’t be edited or deleted from the app.
      </PageHead>
      <div className="stack-lg">
        <form className="row" style={{ gap: 8 }} action="/admin/audit">
          <label className="sr-only" htmlFor="audit-action">
            Event type
          </label>
          <select id="audit-action" name="action" className="select" defaultValue={action} style={{ width: 'auto' }}>
            <option value="">All events</option>
            {Object.entries(PLATFORM_ACTION).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button className="btn btn--secondary" type="submit">
            Filter
          </button>
        </form>
        {data && data.length > 0 ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Event</th>
                  <th scope="col">By</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {data.map((e) => {
                  const actor = e.actor as { id: string; full_name: string; email: string } | null;
                  const meta = Object.entries((e.metadata ?? {}) as Record<string, unknown>).filter(([, v]) => v !== null && v !== '' && v !== false);
                  return (
                    <tr key={e.id}>
                      <td className="muted" title={new Date(e.created_at).toISOString()}>
                        {relativeTime(e.created_at)}
                      </td>
                      <td>
                        <span className="cell-strong">{PLATFORM_ACTION[e.action] ?? e.action}</span>
                        {e.target_type === 'user' && e.target_id && (
                          <>
                            <br />
                            <a className="link small" href={`/admin/users/${e.target_id}`}>
                              View account
                            </a>
                          </>
                        )}
                        {e.target_type === 'invitation' && e.target_id && (
                          <>
                            <br />
                            <a className="link small" href={`/admin/invitations/${e.target_id}`}>
                              View invitation
                            </a>
                          </>
                        )}
                      </td>
                      <td>{actor ? actor.full_name || actor.email : <span className="faint">System</span>}</td>
                      <td className="small muted" style={{ maxWidth: 360 }}>
                        {meta.length ? meta.map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ') : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No events recorded" />
        )}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="small faint">
            {(count ?? 0).toLocaleString('en-GB')} events{pages > 1 ? ` · page ${page} of ${pages}` : ''}
          </span>
          <span className="row" style={{ gap: 8 }}>
            {page > 1 && (
              <a className="btn btn--secondary btn--sm" href={href(page - 1)}>
                Newer
              </a>
            )}
            {page < pages && (
              <a className="btn btn--secondary btn--sm" href={href(page + 1)}>
                Older
              </a>
            )}
          </span>
        </div>
      </div>
    </>
  );
}
