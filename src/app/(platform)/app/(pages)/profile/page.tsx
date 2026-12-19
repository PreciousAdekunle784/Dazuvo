import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { Notice, PageHead } from '@/ui/Feedback';
import { Avatar, SetBlock, SetRow } from '@/ui/Settings';
import { EmailForm, ProfileForm } from '@/features/settings/Forms';
import { shortDate } from '@/lib/format';
import { loadPlan } from '@/features/settings/loaders';

export const metadata: Metadata = { title: 'My profile' };

const STATUS: Record<string, string> = { active: 'Active', pending_verification: 'Waiting for email confirmation', waitlisted: 'On the waitlist', suspended: 'Suspended' };
const ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', billing: 'Billing manager' };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, user, profile, workspace, role } = await requireWorkspace();
  const plan = await loadPlan(supabase, workspace.id);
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
          <Avatar name={shown} size={72} />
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
          <SetRow title="Password and sessions" desc="Change your password or sign out other devices.">
            <a className="btn btn--secondary" href="/app/settings/security" style={{ justifySelf: 'start' }}>
              Open security settings
            </a>
          </SetRow>
        </SetBlock>

        <SetBlock id="manage" title="Account management">
          <SetRow title="Sign out" desc="Sign out of DAZUVO on this device.">
            <form action="/auth/signout" method="post">
              <button className="btn btn--secondary" type="submit">
                Sign out
              </button>
            </form>
          </SetRow>
        </SetBlock>
      </div>
    </>
  );
}
