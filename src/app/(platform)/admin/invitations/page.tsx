import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { EmptyState, Notice, PageHead, StatusPill } from '@/ui/Feedback';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { InvitationForm } from '@/features/admin/InvitationForm';
import { revokeInvitationAction } from '@/features/admin/actions';
import { ERROR_TEXT, inviteState } from '@/features/admin/labels';
import { shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Invitations' };

const STATES = [
  { key: '', label: 'All' },
  { key: 'valid', label: 'Live' },
  { key: 'exhausted', label: 'Used up' },
  { key: 'expired', label: 'Expired' },
  { key: 'revoked', label: 'Revoked' },
];

export default async function AdminInvitations({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  const batch = sp.batch && /^[0-9a-f-]{36}$/i.test(sp.batch) ? sp.batch : undefined;
  let q = supabase
    .from('invitations')
    .select('id, label, token_hint, email, max_uses, use_count, expires_at, revoked_at, cohort, batch_id, created_at')
    .order('created_at', { ascending: false })
    .limit(300);
  if (batch) q = q.eq('batch_id', batch);
  const { data } = await q;
  const state = STATES.find((s) => s.key === sp.state)?.key ?? '';
  const rows = (data ?? []).map((i) => ({ ...i, state: inviteState(i) })).filter((i) => !state || i.state === state);
  const href = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ state, batch, ...over })) if (v) p.set(k, v);
    const s = p.toString();
    return `/admin/invitations${s ? `?${s}` : ''}`;
  };
  const back = href({});

  return (
    <>
      <PageHead eyebrow="Platform admin" title="Invitations">
        Invitation links grant access in every mode, as long as registration is open. Only a hash of each link is stored.
      </PageHead>
      <div className="cols">
        <div className="stack-lg">
          {sp.done === 'revoked' && <Notice tone="success">Revoked. Those links no longer work.</Notice>}
          {sp.error && <Notice tone="error">{ERROR_TEXT[sp.error] ?? ERROR_TEXT.failed}</Notice>}
          {batch && (
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <span className="small">
                Showing one batch. <a className="link" href={href({ batch: undefined })}>Show all</a>
              </span>
              <form action={revokeInvitationAction}>
                <input type="hidden" name="batchId" value={batch} />
                <input type="hidden" name="back" value={back} />
                <ConfirmButton message="Revoke every live link in this batch?">Revoke whole batch</ConfirmButton>
              </form>
            </div>
          )}
          <nav className="tabs" aria-label="Filter invitations">
            {STATES.map((s) => (
              <a key={s.key} href={href({ state: s.key || undefined })} aria-current={s.key === state ? 'page' : undefined}>
                {s.label}
              </a>
            ))}
          </nav>
          {rows.length > 0 ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Invitation</th>
                    <th scope="col">Status</th>
                    <th scope="col">Used</th>
                    <th scope="col">Expires</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <a className="cell-strong link" href={`/admin/invitations/${i.id}`}>
                          {i.label || 'Unlabelled'}
                        </a>
                        <br />
                        <span className="faint mono small">{i.token_hint}…</span>
                        {i.email && <span className="faint small"> · {i.email}</span>}
                        {i.cohort && <span className="faint small"> · {i.cohort}</span>}
                        {i.batch_id && !batch && (
                          <>
                            {' '}
                            · <a className="link small" href={href({ batch: i.batch_id })}>batch</a>
                          </>
                        )}
                      </td>
                      <td>
                        <StatusPill status={i.state} />
                      </td>
                      <td className="mono">
                        {i.use_count}
                        {i.max_uses !== null ? ` / ${i.max_uses}` : ' / ∞'}
                      </td>
                      <td className="muted">{i.expires_at ? shortDate(i.expires_at) : 'Never'}</td>
                      <td style={{ textAlign: 'right' }}>
                        {i.state === 'valid' && (
                          <form action={revokeInvitationAction}>
                            <input type="hidden" name="id" value={i.id} />
                            <input type="hidden" name="back" value={back} />
                            <ConfirmButton message="Revoke this invitation link?" className="btn btn--quiet btn--sm">
                              Revoke
                            </ConfirmButton>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No invitations in this view">Create one with the form.</EmptyState>
          )}
        </div>
        <aside className="stack-lg">
          <section className="section" aria-labelledby="new-inv">
            <div className="section__head">
              <h2 className="eyebrow" id="new-inv">
                New invitation
              </h2>
            </div>
            <InvitationForm />
          </section>
        </aside>
      </div>
    </>
  );
}
