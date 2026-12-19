import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { SetBlock, SetRow } from '@/ui/Settings';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { PasswordForm } from '@/features/settings/Forms';
import { signOutEverywhereAction } from '@/features/settings/actions';
import { shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Security' };

export default async function SecuritySettings() {
  const { user, profile } = await requireWorkspace();
  return (
    <>
      <SetBlock id="signin" title="Sign-in">
        <SetRow title="Email address" desc="You sign in with this address. Change it from your profile.">
          <p className="set-row__value">
            {profile.email}{' '}
            <span className={`pill ${user.email_confirmed_at ? 'pill--active' : 'pill--plain'}`}>{user.email_confirmed_at ? 'Verified' : 'Not verified'}</span>
          </p>
        </SetRow>
        <SetRow title="Sign-in method" desc="DAZUVO accounts sign in with an email address and password.">
          <p className="set-row__value">Email and password</p>
        </SetRow>
        {user.last_sign_in_at && (
          <SetRow title="Last sign-in">
            <p className="set-row__value">{shortDate(user.last_sign_in_at)}</p>
          </SetRow>
        )}
      </SetBlock>
      <SetBlock id="password" title="Password" lead="You’ll need your current password. Other devices are signed out when it changes.">
        <PasswordForm />
      </SetBlock>
      <SetBlock id="sessions" title="Sessions">
        <SetRow title="Sign out everywhere" desc="Signs out every device and browser, including this one. Use it if you’ve lost a device or signed in somewhere shared.">
          <form action={signOutEverywhereAction}>
            <ConfirmButton className="btn btn--secondary" message="Sign out on every device, including this one?">
              Sign out everywhere
            </ConfirmButton>
          </form>
        </SetRow>
      </SetBlock>
    </>
  );
}
