import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthFrame, JourneyAside } from '@/features/auth/AuthFrame';
import { SignOutButton } from '@/features/auth/SignOutButton';
import { requireUser, homeFor } from '@/server/auth/session';

export const metadata: Metadata = { title: 'You’re on the waitlist' };

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : null);

export default async function WaitlistPage() {
  const { profile } = await requireUser('/waitlist');
  if (profile.account_status !== 'waitlisted') redirect(homeFor(profile));
  return (
    <AuthFrame
      eyebrow="Early access"
      title="You’re on the waitlist"
      intro="Your email is confirmed and your account is reserved. Early-access places are limited right now; we’ll email you as soon as your account is activated."
      aside={<JourneyAside current={3} />}
    >
      <div className="stack">
        <dl className="status-card">
          <div>
            <dt className="eyebrow">Account</dt>
            <dd>{profile.email}</dd>
          </div>
          {profile.waitlisted_at && (
            <div>
              <dt className="eyebrow">On the waitlist since</dt>
              <dd>{fmt(profile.waitlisted_at)}</dd>
            </div>
          )}
          <div>
            <dt className="eyebrow">What happens next</dt>
            <dd className="muted">Nothing for you to do. When a place opens, your account switches to active and you can sign in and set up your workspace.</dd>
          </div>
        </dl>
        <SignOutButton />
      </div>
    </AuthFrame>
  );
}
