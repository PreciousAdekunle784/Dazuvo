import type { Metadata } from 'next';
import { requireWorkspace, canManageWorkspace } from '@/server/auth/session';
import { Notice } from '@/ui/Feedback';
import { Avatar, SetBlock } from '@/ui/Settings';
import { avatarSrc } from '@/lib/avatar';
import { InviteForm } from '@/features/team/InviteForm';
import { removeMemberAction, revokeTeamInviteAction, setMemberRoleAction } from '@/features/team/actions';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { relativeTime, shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Members' };

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };

export default async function MembersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, workspace, role, profile } = await requireWorkspace();
  const manage = canManageWorkspace(role);
  const [{ data: members }, { data: invites }] = await Promise.all([
    supabase.from('workspace_members').select('user_id, role, created_at, profile:profiles(full_name, display_name, email, professional_role, bio, avatar_path)').eq('workspace_id', workspace.id).order('created_at'),
    manage
      ? supabase.from('workspace_invitations').select('id, email, role, created_at, expires_at, accepted_at, revoked_at').eq('workspace_id', workspace.id).order('created_at', { ascending: false }).limit(50)
      : Promise.resolve({ data: [] as never[] }),
  ]);
  const pending = (invites ?? []).filter((i) => !i.accepted_at && !i.revoked_at && new Date(i.expires_at) > new Date());

  return (
    <>
      {sp.error && <Notice tone="error">That change isn’t allowed for your role.</Notice>}
      <SetBlock id="members" title="Members" lead={`Everyone in ${workspace.name} shares the same Business Brain, projects and files.`} aside={<span className="mono">{members?.length ?? 0}</span>}>
        <div className="table-wrap" style={{ marginTop: 8 }}>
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
                const p = m.profile as { full_name: string; display_name: string | null; email: string; professional_role: string | null; bio: string | null; avatar_path: string | null } | null;
                const name = p?.display_name || p?.full_name || p?.email || 'Member';
                const self = m.user_id === profile.id;
                const canEdit = manage && !self && m.role !== 'owner' && (role === 'owner' || m.role === 'member');
                return (
                  <tr key={m.user_id}>
                    <td>
                      <span className="row" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                        <Avatar name={name} size={32} src={avatarSrc(p ? { id: m.user_id, avatar_path: p.avatar_path } : null)} />
                        <span>
                          <span className="cell-strong">{name}</span>
                          {self && <span className="faint"> (you)</span>}
                          <br />
                          <span className="faint">{p?.email}</span>
                          {p?.professional_role && <span className="faint"> · {p.professional_role}</span>}
                          {p?.bio && (
                            <span className="small muted" style={{ display: 'block', maxWidth: '48ch' }}>
                              {p.bio}
                            </span>
                          )}
                        </span>
                      </span>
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
                          <ConfirmButton className="btn btn--quiet btn--sm" message={self ? `Leave ${workspace.name}?` : `Remove ${name} from ${workspace.name}?`}>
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
      </SetBlock>

      {manage && pending.length > 0 && (
        <SetBlock id="pending" title="Pending invitations" aside={<span className="mono">{pending.length}</span>}>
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
        </SetBlock>
      )}

      {manage ? (
        <SetBlock id="invite" title="Invite someone" lead="They’ll need a DAZUVO account with this email address. Invitations work once and expire after 14 days.">
          <div style={{ paddingTop: 20 }}>
            <InviteForm canInviteAdmins={role === 'owner'} email={sp.email} />
          </div>
        </SetBlock>
      ) : (
        <SetBlock id="your-role" title="Your role">
          <p className="set-block__lead">You’re a member. Owners and admins can invite people and change roles.</p>
        </SetBlock>
      )}

      <SetBlock id="roles" title="Roles">
        <dl className="facts" style={{ marginTop: 8 }}>
          <div>
            <dt>Owner</dt>
            <dd>Everything, including managing admins. One per workspace.</dd>
          </div>
          <div>
            <dt>Admin</dt>
            <dd>Manages members, invitations and workspace settings.</dd>
          </div>
          <div>
            <dt>Member</dt>
            <dd>Works on the Business Brain, projects and files.</dd>
          </div>
        </dl>
      </SetBlock>
    </>
  );
}
