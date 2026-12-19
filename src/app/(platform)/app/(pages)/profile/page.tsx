import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { Notice, PageHead } from '@/ui/Feedback';
import { Avatar, SetBlock, SetRow } from '@/ui/Settings';
import { EmailForm, ProfileForm } from '@/features/settings/Forms';
import { shortDate } from '@/lib/format';
import { loadPlan } from '@/features/settings/loaders';
import { AvatarEditor } from '@/features/account/AvatarEditor';
import { DeleteAccountForm } from '@/features/account/DeleteAccountForm';
import type { DeletionCheck } from '@/features/account/accountActions';
import { avatarSrc } from '@/lib/avatar';

export const metadata: Metadata = { title: 'My profile' };

const STATUS: Record<string, string> = { active: 'Active', pending_verification: 'Waiting for email confirmation', waitlisted: 'On the waitlist', suspended: 'Suspended' };
const ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', billing: 'Billing manager' };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, user, profile, workspace, role } = await requireWorkspace();
  const [plan, { data: deletion }] = await Promise.all([loadPlan(supabase, workspace.id), supabase.rpc('account_deletion_check')]);
  const blockers = (deletion as unknown as DeletionCheck | null) ?? { shared: [], paid: [], solo: [] };
  const picture = avatarSrc(profile);
  const shown = profile.display_name?.trim() || profile.full_name || profile.email;
  const verified = !!user.email_confirmed_at;

  return (
    <>
      <PageHead eyebrow="Account" title="My profile">
        Your personal account. It goes with you to every workspace you join.
      </PageHead>
      <div className="console__body" style={{ marginInline: 0 }}>
        {sp.email === 'updated' && <Notice tone="success">Your email address is now {profile.email}.</Notice>}
        {sp.email === 'partial' && <Notice>One address confirmed. Open the link we sent to the other address to finish the change.</Notice>}
        {sp.email === 'link' && <Notice tone="error">That confirmation link has expired or was already used. Start the change again.</Notice>}

        <header className="identity" data-testid="profile-identity">
          <Avatar name={shown} size={72} src={picture} />
          <div className="identity__text">
            <h2 className="identity__name">{shown}</h2>
            <p className="identity__meta">
              {profile.display_name && profile.full_name && profile.display_name !== profile.full_name && <span>{profile.full_name}</span>}
              <span>{profile.email}</span>
              <span className={`pill ${verified ? 'pill--active' : 'pill--plain'}`}>{verified ? 'Verified' : 'Not verified'}</span>
              <span>Joined {shortDate(profile.created_at)}</span>
            </p>
          </div>
        </header>

        <SetBlock id="personal" title="Personal information" lead="Your name and role appear to teammates in the workspaces you share.">
          <SetRow title="Picture" desc="A square picture works best. It’s resized and stored privately.">
            <AvatarEditor name={shown} src={picture} />
          </SetRow>
          <ProfileForm
            initial={{
              firstName: profile.first_name ?? profile.full_name.split(' ')[0] ?? '',
              lastName: profile.last_name ?? profile.full_name.split(' ').slice(1).join(' '),
              displayName: profile.display_name ?? '',
              role: profile.professional_role ?? '',
              bio: profile.bio ?? '',
            }}
          />
        </SetBlock>

        <SetBlock id="email" title="Email address">
          <div style={{ paddingTop: 20 }}>
            <EmailForm email={profile.email} />
          </div>
        </SetBlock>

        <SetBlock id="account" title="Account">
          <SetRow title="Primary email">
            <p className="set-row__value">
              {profile.email} <span className={`pill ${verified ? 'pill--active' : 'pill--plain'}`}>{verified ? 'Verified' : 'Not verified'}</span>
            </p>
          </SetRow>
          <SetRow title="Account status">
            <p className="set-row__value">{STATUS[profile.account_status] ?? profile.account_status}</p>
          </SetRow>
          <SetRow title="Sign-in method">
            <p className="set-row__value">Email and password</p>
          </SetRow>
          <SetRow title="Current workspace" desc="Plans belong to workspaces, not to people.">
            <p className="set-row__value">
              {workspace.name} · {ROLE[role] ?? role}
              {plan && <span className="muted"> · {plan.name} plan</span>}
            </p>
          </SetRow>
          <SetRow title="Joined">
            <p className="set-row__value">{shortDate(profile.created_at)}</p>
          </SetRow>
        </SetBlock>

        <SetBlock id="profile-security" title="Security">
          <SetRow title="Password, two-step verification and devices" desc="Change your password, ask for a code at sign-in, or sign out other devices.">
            <a className="btn btn--secondary" href="/app/settings/security" style={{ justifySelf: 'start' }}>
              Open security settings
            </a>
          </SetRow>
        </SetBlock>

        <SetBlock id="manage" title="Account management">
          <SetRow title="Download your data" desc="Your profile, preferences, workspaces, conversations and security history, as a JSON file.">
            <a className="btn btn--secondary" href="/api/account/export" download data-testid="export-link">
              Download my data
            </a>
          </SetRow>
          <SetRow title="Sign out" desc="Sign out of DAZUVO on this device.">
            <form action="/auth/signout" method="post">
              <button className="btn btn--secondary" type="submit">
                Sign out
              </button>
            </form>
          </SetRow>
        </SetBlock>

        <section className="danger-zone" id="delete" aria-labelledby="delete-title">
          <div className="set-row set-row--stack">
            <div>
              <p className="set-row__title" id="delete-title">
                Delete account
              </p>
              <p className="set-row__desc">Permanently deletes your DAZUVO account. Workspaces other people use stay with them.</p>
            </div>
            <div className="set-row__control" data-testid="deletion-state">
              {blockers.shared.length > 0 || blockers.paid.length > 0 ? (
                <div className="stack">
                  <Notice tone="warn" title="Before you can delete your account">
                    <ul className="plain-list">
                      {blockers.shared.map((w) => (
                        <li key={w.id}>
                          You own <strong>{w.name}</strong>, which {w.members - 1 === 1 ? '1 other person uses' : `${w.members - 1} other people use`}. Make someone else its owner, or remove them.
                        </li>
                      ))}
                      {blockers.paid.map((w) => (
                        <li key={w.id}>
                          <strong>{w.name}</strong> has a paid plan. Cancel it first.
                        </li>
                      ))}
                    </ul>
                  </Notice>
                  <div>
                    <a className="btn btn--secondary btn--sm" href="/app/workspace/members">
                      Manage workspace members
                    </a>
                  </div>
                </div>
              ) : (
                <DeleteAccountForm soloWorkspaces={blockers.solo.map((w) => w.name)} />
              )}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
