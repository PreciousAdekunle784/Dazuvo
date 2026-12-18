import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireAdmin } from '@/server/auth/session';
import { Notice, PageHead, StatusPill } from '@/ui/Feedback';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { revokeInvitationAction } from '@/features/admin/actions';
import { inviteState } from '@/features/admin/labels';
import { shortDate, relativeTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Invitation' };

export default async function AdminInvitation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase } = await requireAdmin();
  const [{ data: inv }, { data: redemptions }] = await Promise.all([
    supabase.from('invitations').select('*, creator:profiles!invitations_created_by_fkey(full_name, email)').eq('id', id).maybeSingle(),
    supabase.from('invitation_redemptions').select('id, redeemed_at, user:profiles(id, full_name, email, account_status)').eq('invitation_id', id).order('redeemed_at', { ascending: false }),
  ]);
  if (!inv) notFound();
  const state = inviteState(inv);
  const creator = inv.creator as { full_name: string; email: string } | null;

  return (
    <>
      <PageHead
        eyebrow="Invitation"
        title={inv.label || 'Unlabelled invitation'}
        actions={
          state === 'valid' ? (
            <form action={revokeInvitationAction}>
              <input type="hidden" name="id" value={inv.id} />
              <input type="hidden" name="back" value={`/admin/invitations/${inv.id}`} />
              <ConfirmButton message="Revoke this invitation link?" className="btn btn--danger">
                Revoke
              </ConfirmButton>
            </form>
          ) : undefined
        }
      >
        Link starting {inv.token_hint}…. The full link was shown once when it was created.
      </PageHead>
      <div className="cols">
        <div className="stack-lg">
          {sp.done === 'revoked' && <Notice tone="success">Revoked. The link no longer works.</Notice>}
          <section className="section" aria-labelledby="red">
            <div className="section__head">
              <h2 className="eyebrow" id="red">
                Redemptions
              </h2>
              <span className="mono">{redemptions?.length ?? 0}</span>
            </div>
            {redemptions && redemptions.length > 0 ? (
              <ul className="ledger" role="list">
                {redemptions.map((r) => {
                  const u = r.user as { id: string; full_name: string; email: string; account_status: string } | null;
                  return (
                    <li key={r.id}>
                      <div className="ledger__main">
                        {u ? (
                          <a className="ledger__title" href={`/admin/users/${u.id}`}>
                            {u.full_name || u.email}
                          </a>
                        ) : (
                          <span className="ledger__title">Deleted account</span>
                        )}
                        <span className="ledger__meta">{relativeTime(r.redeemed_at)}</span>
                      </div>
                      {u && <StatusPill status={u.account_status} />}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted">Nobody has registered with this link yet.</p>
            )}
          </section>
        </div>
        <aside>
          <section className="section">
            <div className="section__head">
              <h2 className="eyebrow">Details</h2>
              <StatusPill status={state} />
            </div>
            <dl className="facts">
              <div>
                <dt>Uses</dt>
                <dd>
                  {inv.use_count} of {inv.max_uses ?? 'unlimited'}
                </dd>
              </div>
              <div>
                <dt>Expires</dt>
                <dd>{inv.expires_at ? shortDate(inv.expires_at) : 'Never'}</dd>
              </div>
              <div>
                <dt>Restricted to</dt>
                <dd>{inv.email ?? 'Anyone with the link'}</dd>
              </div>
              <div>
                <dt>Cohort</dt>
                <dd>{inv.cohort ?? '—'}</dd>
              </div>
              <div>
                <dt>Batch</dt>
                <dd>{inv.batch_id ? <a className="link" href={`/admin/invitations?batch=${inv.batch_id}`}>View batch</a> : '—'}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>
                  {shortDate(inv.created_at)}
                  {creator ? ` by ${creator.full_name || creator.email}` : ''}
                </dd>
              </div>
              {inv.revoked_at && (
                <div>
                  <dt>Revoked</dt>
                  <dd>{shortDate(inv.revoked_at)}</dd>
                </div>
              )}
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}
