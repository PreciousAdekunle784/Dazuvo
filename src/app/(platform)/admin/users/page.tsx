import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { Notice, PageHead, StatusPill, EmptyState } from '@/ui/Feedback';
import { UserActions } from '@/features/admin/UserActions';
import { ERROR_TEXT } from '@/features/admin/labels';
import { shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Users' };

const STATUSES = [
  { key: '', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'waitlisted', label: 'Waitlisted' },
  { key: 'pending_verification', label: 'Unverified' },
  { key: 'suspended', label: 'Suspended' },
] as const;
const PAGE = 50;
const DONE: Record<string, string> = { suspended: 'Account suspended.', activated: 'Access granted.', waitlisted: 'Moved to the waitlist.' };

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

export default async function AdminUsers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile: me } = await requireAdmin();
  const status = STATUSES.find((s) => s.key === sp.status)?.key ?? '';
  const q = (sp.q ?? '').trim().slice(0, 80);
  const page = Math.max(1, Math.min(1000, Number.parseInt(sp.page ?? '1', 10) || 1));

  let query = supabase
    .from('profiles')
    .select('id, full_name, email, account_status, platform_role, verified_at, onboarding_step, onboarding_completed_at, cohort, created_at, workspace_members(count)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (status) query = query.eq('account_status', status);
  if (sp.onboarding === 'done') query = query.not('onboarding_completed_at', 'is', null);
  if (q) {
    const like = `%${escapeLike(q.replace(/[,()"'\\:]/g, ' '))}%`;
    query = query.or(`email.ilike.${like},full_name.ilike.${like}`);
  }
  const { data: users, count } = await query;
  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (over: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { status, q, onboarding: sp.onboarding, page: undefined, ...over } as Record<string, string | number | undefined>;
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== '' && !(k === 'page' && v === 1)) p.set(k, String(v));
    const s = p.toString();
    return `/admin/users${s ? `?${s}` : ''}`;
  };
  const back = qs({ page });

  return (
    <>
      <PageHead eyebrow="Platform admin" title="Users">
        Every account, its access status and onboarding progress.
      </PageHead>
      <div className="stack-lg">
        {sp.done && DONE[sp.done] && <Notice tone="success">{DONE[sp.done]}</Notice>}
        {sp.error && <Notice tone="error">{ERROR_TEXT[sp.error] ?? ERROR_TEXT.failed}</Notice>}

        <div className="row" style={{ justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <nav className="tabs" aria-label="Filter by status" style={{ borderBottom: 0 }}>
            {STATUSES.map((s) => (
              <a key={s.key} href={qs({ status: s.key, onboarding: undefined })} aria-current={s.key === status && !sp.onboarding ? 'page' : undefined}>
                {s.label}
              </a>
            ))}
          </nav>
          <form className="row" role="search" style={{ gap: 8 }} action="/admin/users">
            {status && <input type="hidden" name="status" value={status} />}
            <label className="sr-only" htmlFor="user-q">
              Search by name or email
            </label>
            <input id="user-q" name="q" className="input" defaultValue={q} placeholder="Name or email" style={{ width: 240 }} />
            <button className="btn btn--secondary" type="submit">
              Search
            </button>
          </form>
        </div>

        {users && users.length > 0 ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Status</th>
                  <th scope="col">Onboarding</th>
                  <th scope="col">Workspaces</th>
                  <th scope="col">Joined</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const ws = (u.workspace_members as unknown as { count: number }[])[0]?.count ?? 0;
                  return (
                    <tr key={u.id}>
                      <td>
                        <a className="cell-strong link" href={`/admin/users/${u.id}`}>
                          {u.full_name || u.email}
                        </a>
                        {u.platform_role === 'admin' && <span className="pill pill--dark" style={{ marginLeft: 6 }}>Admin</span>}
                        <br />
                        <span className="faint">{u.email}</span>
                      </td>
                      <td>
                        <StatusPill status={u.account_status} />
                        {u.cohort && <div className="small faint">{u.cohort}</div>}
                      </td>
                      <td className="muted">{u.onboarding_completed_at ? 'Complete' : u.account_status === 'active' ? `Step ${Math.min(u.onboarding_step, 5)} of 5` : '—'}</td>
                      <td className="mono">{ws}</td>
                      <td className="muted">{shortDate(u.created_at)}</td>
                      <td>
                        <UserActions id={u.id} status={u.account_status} verified={Boolean(u.verified_at)} self={u.id === me.id} back={back} compact />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title={q ? `No accounts match “${q}”` : 'No accounts in this view'} />
        )}

        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="small faint">
            {total.toLocaleString('en-GB')} {total === 1 ? 'account' : 'accounts'}
            {pages > 1 && ` · page ${page} of ${pages}`}
          </span>
          {pages > 1 && (
            <span className="row" style={{ gap: 8 }}>
              {page > 1 && (
                <a className="btn btn--secondary btn--sm" href={qs({ page: page - 1 })}>
                  Previous
                </a>
              )}
              {page < pages && (
                <a className="btn btn--secondary btn--sm" href={qs({ page: page + 1 })}>
                  Next
                </a>
              )}
            </span>
          )}
        </div>
      </div>
    </>
  );
}
