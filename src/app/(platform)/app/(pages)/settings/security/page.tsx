import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { SetBlock, SetRow } from '@/ui/Settings';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { Notice } from '@/ui/Feedback';
import { PasswordForm } from '@/features/settings/Forms';
import { signOutEverywhereAction } from '@/features/settings/actions';
import { revokeSessionAction, signOutOthersAction } from '@/features/account/securityActions';
import { MfaDisable, MfaSetup } from '@/features/account/SecurityForms';
import { ACCOUNT_EVENT } from '@/lib/accountEvents';
import { describeDevice } from '@/lib/device';
import { dateTime, relativeTime, shortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Security' };

const SESSION_NOTICE: Record<string, { tone: 'success' | 'error' | 'info'; text: string }> = {
  revoked: { tone: 'success', text: 'That device has been signed out.' },
  others: { tone: 'success', text: 'Every other device has been signed out.' },
  gone: { tone: 'info', text: 'That session had already ended.' },
  current: { tone: 'info', text: 'To sign out this device, use Sign out in the account menu.' },
  failed: { tone: 'error', text: 'The device couldn’t be signed out. Try again.' },
};

export default async function SecuritySettings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, user, profile, sessionId, hasFactor } = await requireWorkspace();
  const [{ data: sessions }, { data: events }] = await Promise.all([supabase.rpc('my_sessions'), supabase.rpc('my_security_events')]);
  const list = sessions ?? [];
  const others = list.filter((s) => s.id !== sessionId);
  const factor = (user.factors ?? []).find((f) => f.status === 'verified');
  const notice = sp.sessions ? SESSION_NOTICE[sp.sessions] : undefined;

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
            <p className="set-row__value">{dateTime(user.last_sign_in_at)}</p>
          </SetRow>
        )}
      </SetBlock>

      {sp.mfa === 'on' && <Notice tone="success">Two-step verification is on. You’ll be asked for a code each time you sign in.</Notice>}
      {sp.mfa === 'off' && <Notice tone="success">Two-step verification is off.</Notice>}
      <SetBlock
        id="mfa"
        title="Two-step verification"
        lead="Ask for a code from an authenticator app as well as your password when you sign in, so a stolen password isn’t enough."
        aside={<span className={`pill ${hasFactor ? 'pill--active' : 'pill--plain'}`} data-testid="mfa-status">{hasFactor ? 'On' : 'Off'}</span>}
      >
        {hasFactor ? (
          <SetRow title="Authenticator app" desc={factor ? `Added ${shortDate(factor.created_at)}. You’ll be asked for a code each time you sign in.` : undefined}>
            <MfaDisable />
          </SetRow>
        ) : (
          <SetRow title="Authenticator app" desc="Takes about a minute. Have your phone ready." stack>
            <MfaSetup />
          </SetRow>
        )}
      </SetBlock>

      <SetBlock id="password" title="Password" lead="You’ll need your current password. Other devices are signed out when it changes.">
        <PasswordForm />
      </SetBlock>

      <SetBlock id="sessions" title="Where you’re signed in" lead="Devices and browsers signed in to your account. Sign out any you don’t recognise, then change your password.">
        {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
        <ul className="devices" role="list" data-testid="sessions">
          {list.map((s) => {
            const current = s.id === sessionId;
            return (
              <li key={s.id} data-current={current ? '' : undefined}>
                <div className="devices__main">
                  <p className="devices__name">
                    {describeDevice(s.user_agent)} {current && <span className="pill pill--active">This device</span>}
                  </p>
                  <p className="devices__meta">
                    {s.ip ? `${s.ip} · ` : ''}Signed in {shortDate(s.created_at)} · Active {relativeTime(s.last_active_at)}
                    {s.aal === 'aal2' ? ' · Verified with code' : ''}
                  </p>
                </div>
                {!current && (
                  <form action={revokeSessionAction}>
                    <input type="hidden" name="id" value={s.id} />
                    <button type="submit" className="btn btn--secondary btn--sm">
                      Sign out
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
        <div className="set-actions">
          {others.length > 0 && (
            <form action={signOutOthersAction}>
              <ConfirmButton className="btn btn--secondary" message={`Sign out ${others.length === 1 ? 'the other device' : `all ${others.length} other devices`}? This device stays signed in.`}>
                Sign out other devices
              </ConfirmButton>
            </form>
          )}
          <form action={signOutEverywhereAction}>
            <ConfirmButton className="btn btn--quiet" message="Sign out on every device, including this one?">
              Sign out everywhere
            </ConfirmButton>
          </form>
        </div>
      </SetBlock>

      <SetBlock id="history" title="Recent security activity" lead="Changes to how your account signs in, as DAZUVO recorded them.">
        {events && events.length > 0 ? (
          <ul className="devices" role="list" data-testid="security-events">
            {events.map((e, i) => (
              <li key={`${e.created_at}-${i}`}>
                <div className="devices__main">
                  <p className="devices__name">{ACCOUNT_EVENT[e.action] ?? e.action}</p>
                </div>
                <span className="devices__meta" title={dateTime(e.created_at)}>
                  {relativeTime(e.created_at)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Nothing recorded yet. Password changes, two-step verification and sign-outs will appear here.</p>
        )}
      </SetBlock>
    </>
  );
}
