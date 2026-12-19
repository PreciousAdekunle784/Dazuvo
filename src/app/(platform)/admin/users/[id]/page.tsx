import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireAdmin } from '@/server/auth/session';
import { createAdminClient } from '@/server/supabase/admin';
import { resetUserMfaAction } from '@/features/admin/actions';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { Notice, PageHead, StatusPill } from '@/ui/Feedback';
import { UserActions } from '@/features/admin/UserActions';
import { ERROR_TEXT, PLATFORM_ACTION } from '@/features/admin/labels';
import { relativeTime, shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Account' };

const DONE: Record<string, string> = {
  suspended: 'Account suspended.',
  activated: 'Access granted.',
  waitlisted: 'Moved to the waitlist.',
  mfa_reset: 'Two-step verification was reset and every session ended. They can sign in with their password and set it up again.',
};

export default async function AdminUser({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile: me } = await requireAdmin();
  const [{ data: u }, { data: memberships }, { data: events }] = await Promise.all([
    supabase.from('profiles').select('*, invitation:invitations!profiles_invitation_fk(id, label, token_hint)').eq('id', id).maybeSingle(),
    supabase.from('workspace_members').select('role, created_at, workspace:workspaces(id, name)').eq('user_id', id).order('created_at'),
    supabase.from('audit_logs').select('id, action, created_at, metadata, actor:profiles(full_name, email)').eq('scope', 'platform').eq('target_id', id).order('created_at', { ascending: false }).limit(30),
  ]);
  if (!u) notFound();
  // Whether two-step verification is on, from Supabase Auth (server only).
  const admin = createAdminClient();
  const factors = admin ? ((await admin.auth.admin.mfa.listFactors({ userId: id })).data?.factors ?? []) : [];
  const mfaOn = factors.some((f) => f.status === 'verified');
  const inv = u.invitation as { id: string; label: string | null; token_hint: string } | null;

  return (
    <>
      <PageHead eyebrow="Account" title={u.full_name || u.email} actions={<UserActions id={u.id} status={u.account_status} verified={Boolean(u.verified_at)} self={u.id === me.id} back={`/admin/users/${u.id}`} />}>
        {u.email}
      </PageHead>
      <div className="cols">
        <div className="stack-lg">
          {sp.done && DONE[sp.done] && <Notice tone="success">{DONE[sp.done]}</Notice>}
          {sp.error && <Notice tone="error">{ERROR_TEXT[sp.error] ?? ERROR_TEXT.failed}</Notice>}
          <section className="section" aria-labelledby="ws">
            <div className="section__head">
              <h2 className="eyebrow" id="ws">
                Workspaces
              </h2>
              <span className="mono">{memberships?.length ?? 0}</span>
            </div>
            {memberships && memberships.length > 0 ? (
              <ul className="ledger" role="list">
                {memberships.map((m) => {
                  const w = m.workspace as { id: string; name: string } | null;
                  return w ? (
                    <li key={w.id}>
                      <div className="ledger__main">
                        <a className="ledger__title" href={`/admin/workspaces/${w.id}`}>
                          {w.name}
                        </a>
                        <span className="ledger__meta">Since {shortDate(m.created_at)}</span>
                      </div>
                      <span className="pill pill--plain">{m.role}</span>
                    </li>
                  ) : null;
                })}
              </ul>
            ) : (
              <p className="muted">Not a member of any workspace yet.</p>
            )}
          </section>
          <section className="section" aria-labelledby="hist">
            <div className="section__head">
              <h2 className="eyebrow" id="hist">
                Account history
              </h2>
            </div>
            {events && events.length > 0 ? (
              <ul className="ledger" role="list">
                {events.map((e) => {
                  const actor = e.actor as { full_name: string; email: string } | null;
                  const meta = e.metadata as { reason?: string; to?: string } | null;
                  return (
                    <li key={e.id}>
                      <div className="ledger__main">
                        <span className="ledger__title">
                          {PLATFORM_ACTION[e.action] ?? e.action}
                          {meta?.to && e.action === 'user.status_resolved' ? ` → ${meta.to.replace('_', ' ')}` : ''}
                        </span>
                        <span className="ledger__meta">
                          {actor ? actor.full_name || actor.email : 'System'}
                          {meta?.reason ? ` · “${meta.reason}”` : ''}
                        </span>
                      </div>
                      <span className="small faint">{relativeTime(e.created_at)}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted">No recorded events.</p>
            )}
          </section>
        </div>
        <aside className="stack-lg">
          <section className="section">
            <div className="section__head">
              <h2 className="eyebrow">Details</h2>
              <StatusPill status={u.account_status} />
            </div>
            <dl className="facts">
              <div>
                <dt>Platform role</dt>
                <dd>{u.platform_role === 'admin' ? 'Platform admin' : 'User'}</dd>
              </div>
              <div>
                <dt>Registered</dt>
                <dd>{shortDate(u.created_at)}</dd>
              </div>
              <div>
                <dt>Email verified</dt>
                <dd>{u.verified_at ? shortDate(u.verified_at) : 'Not yet'}</dd>
              </div>
              <div>
                <dt>Access granted</dt>
                <dd>{shortDate(u.activated_at)}</dd>
              </div>
              <div>
                <dt>Onboarding</dt>
                <dd>{u.onboarding_completed_at ? `Completed ${shortDate(u.onboarding_completed_at)}` : `Step ${Math.min(u.onboarding_step, 5)} of 5`}</dd>
              </div>
              <div>
                <dt>Cohort</dt>
                <dd>{u.cohort ?? '—'}</dd>
              </div>
              <div>
                <dt>Invitation</dt>
                <dd>{inv ? `${inv.label ?? 'Unlabelled'} (${inv.token_hint}…)` : '—'}</dd>
              </div>
              <div>
                <dt>Terms</dt>
                <dd>{u.terms_version ? `${u.terms_version}, ${shortDate(u.terms_accepted_at)}` : '—'}</dd>
              </div>
              <div>
                <dt>Two-step verification</dt>
                <dd data-testid="admin-mfa">{mfaOn ? 'On' : 'Off'}</dd>
              </div>
              {u.suspended_at && (
                <div>
                  <dt>Suspended</dt>
                  <dd>
                    {shortDate(u.suspended_at)}
                    {u.suspended_reason ? ` · ${u.suspended_reason}` : ''}
                  </dd>
                </div>
              )}
            </dl>
            {mfaOn && u.id !== me.id && (
              <form action={resetUserMfaAction} className="stack" style={{ marginTop: 16 }}>
                <input type="hidden" name="userId" value={u.id} />
                <p className="muted small">Only for someone who has lost their authenticator app, once you’ve confirmed it’s really them.</p>
                <div>
                  <ConfirmButton className="btn btn--secondary btn--sm" message="Reset two-step verification for this account? Every session they have will end.">
                    Reset two-step verification
                  </ConfirmButton>
                </div>
              </form>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
