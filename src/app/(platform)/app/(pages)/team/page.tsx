import type { Metadata } from 'next';
import { requireWorkspace, canManageWorkspace } from '@/server/auth/session';
import { Notice, PageHead, StatusPill } from '@/ui/Feedback';
import { InviteForm } from '@/features/team/InviteForm';
import { removeMemberAction, revokeTeamInviteAction, setMemberRoleAction } from '@/features/team/actions';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { relativeTime, shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Team' };

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };

export default async function TeamPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, workspace, role, profile } = await requireWorkspace();
  const manage = canManageWorkspace(role);
  const [{ data: members }, { data: invites }] = await Promise.all([
    supabase.from('workspace_members').select('user_id, role, created_at, profile:profiles(full_name, email, professional_role)').eq('workspace_id', workspace.id).order('created_at'),
    manage
      ? supabase.from('workspace_invitations').select('id, email, role, created_at, expires_at, accepted_at, revoked_at').eq('workspace_id', workspace.id).order('created_at', { ascending: false }).limit(50)
      : Promise.resolve({ data: [] as never[] }),
  ]);
  const pending = (invites ?? []).filter((i) => !i.accepted_at && !i.revoked_at && new Date(i.expires_at) > new Date());

  return (
    <>
      <PageHead eyebrow="Management" title="Team">
        People in {workspace.name}. Everyone shares the same Business Brain, projects and files.
      </PageHead>
      <div className="cols">
        <div className="stack-lg">
          {sp.error && <Notice tone="error">That change isn’t allowed for your role.</Notice>}
          <section className="section" aria-labelledby="members">
            <div className="section__head">
              <h2 className="eyebrow" id="members">
                Members
              </h2>
              <span className="mono">{members?.length ?? 0}</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Role</th>
                    <th scope="col">Joined</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(members ?? []).map((m) => {
                    const p = m.profile as { full_name: string; email: string; professional_role: string | null } | null;
                    const self = m.user_id === profile.id;
                    const canEdit = manage && !self && m.role !== 'owner' && (role === 'owner' || m.role === 'member');
                    return (
                      <tr key={m.user_id}>
                        <td>
                          <span className="cell-strong">{p?.full_name || p?.email}</span>
                          {self && <span className="faint"> (you)</span>}
                          <br />
                          <span className="faint">{p?.email}</span>
                        </td>
                        <td>
                          {canEdit && role === 'owner' ? (
                            <form action={setMemberRoleAction} className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                              <input type="hidden" name="userId" value={m.user_id} />
                              <label className="sr-only" htmlFor={`role-${m.user_id}`}>
                                Role
                              </label>
                              <select id={`role-${m.user_id}`} name="role" className="select" defaultValue={m.role} style={{ minHeight: 32, width: 'auto' }}>
                                <option value="member">Member</option>
                                <option value="admin">Admin</option>
                              </select>
                              <button className="btn btn--secondary btn--sm" type="submit">
                                Save
                              </button>
                            </form>
                          ) : (
                            <span className={`pill ${m.role === 'owner' ? 'pill--dark' : 'pill--plain'}`}>{ROLE_LABEL[m.role]}</span>
                          )}
                        </td>
                        <td className="muted">{shortDate(m.created_at)}</td>
                        <td>
                          {(canEdit || (self && m.role !== 'owner')) && (
                            <form action={removeMemberAction}>
                              <input type="hidden" name="userId" value={m.user_id} />
                              <ConfirmButton className="btn btn--quiet btn--sm" message={self ? `Leave ${workspace.name}?` : `Remove ${p?.full_name || p?.email} from ${workspace.name}?`}>
                                {self ? 'Leave' : 'Remove'}
                              </ConfirmButton>
                            </form>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          {manage && pending.length > 0 && (
            <section className="section" aria-labelledby="pending">
              <div className="section__head">
                <h2 className="eyebrow" id="pending">
                  Pending invitations
                </h2>
                <span className="mono">{pending.length}</span>
              </div>
              <ul className="ledger" role="list">
                {pending.map((i) => (
                  <li key={i.id}>
                    <div className="ledger__main">
                      <span className="ledger__title">{i.email}</span>
                      <span className="ledger__meta">
                        {ROLE_LABEL[i.role]} · sent {relativeTime(i.created_at)} · expires {shortDate(i.expires_at)}
                      </span>
                    </div>
                    <form action={revokeTeamInviteAction}>
                      <input type="hidden" name="id" value={i.id} />
                      <button className="btn btn--quiet btn--sm" type="submit">
                        Revoke
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <aside className="stack-lg">
          {manage ? (
            <section className="section" aria-labelledby="invite">
              <div className="section__head">
                <h2 className="eyebrow" id="invite">
                  Invite someone
                </h2>
              </div>
              <InviteForm canInviteAdmins={role === 'owner'} email={sp.email} />
              <p className="small faint">They’ll need a DAZUVO account with this email address. Invitations work once and expire after 14 days.</p>
            </section>
          ) : (
            <section className="section">
              <div className="section__head">
                <h2 className="eyebrow">Your role</h2>
                <StatusPill status="active" />
              </div>
              <p className="small muted">You’re a member. Owners and admins can invite people and change roles.</p>
            </section>
          )}
          <section className="section">
            <div className="section__head">
              <h2 className="eyebrow">Roles</h2>
            </div>
            <dl className="small stack" style={{ gap: 8 }}>
              <div>
                <dt className="cell-strong">Owner</dt>
                <dd className="muted">Everything, including managing admins. One per workspace.</dd>
              </div>
              <div>
                <dt className="cell-strong">Admin</dt>
                <dd className="muted">Manages members, invitations and workspace settings.</dd>
              </div>
              <div>
                <dt className="cell-strong">Member</dt>
                <dd className="muted">Works on the Business Brain, projects and files.</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}
