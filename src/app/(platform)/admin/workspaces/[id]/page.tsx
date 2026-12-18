import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireAdmin } from '@/server/auth/session';
import { PageHead, StatusPill } from '@/ui/Feedback';
import { shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Workspace' };

export default async function AdminWorkspace({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase } = await requireAdmin();
  const [{ data: ws }, { data: members }] = await Promise.all([
    supabase.from('workspaces').select('id, name, slug, plan, created_at').eq('id', id).maybeSingle(),
    supabase.from('workspace_members').select('role, created_at, profile:profiles(id, full_name, email, account_status)').eq('workspace_id', id).order('created_at'),
  ]);
  if (!ws) notFound();
  return (
    <>
      <PageHead eyebrow="Workspace" title={ws.name}>
        Created {shortDate(ws.created_at)} · {ws.slug}
      </PageHead>
      <div className="cols">
        <section className="section" aria-labelledby="members">
          <div className="section__head">
            <h2 className="eyebrow" id="members">
              Members
            </h2>
            <span className="mono">{members?.length ?? 0}</span>
          </div>
          <ul className="ledger" role="list">
            {(members ?? []).map((m) => {
              const p = m.profile as { id: string; full_name: string; email: string; account_status: string } | null;
              return p ? (
                <li key={p.id}>
                  <div className="ledger__main">
                    <a className="ledger__title" href={`/admin/users/${p.id}`}>
                      {p.full_name || p.email}
                    </a>
                    <span className="ledger__meta">
                      {m.role} · since {shortDate(m.created_at)}
                    </span>
                  </div>
                  <StatusPill status={p.account_status} />
                </li>
              ) : null;
            })}
          </ul>
        </section>
        <aside>
          <section className="section">
            <div className="section__head">
              <h2 className="eyebrow">Plan</h2>
            </div>
            <p className="small muted">
              {ws.plan === 'early_access' ? 'Early access.' : ws.plan} Plans and billing are reserved for a later phase and don’t affect sign-in.
            </p>
          </section>
        </aside>
      </div>
    </>
  );
}
