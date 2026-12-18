import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthFrame } from '@/features/auth/AuthFrame';
import { SignOutButton } from '@/features/auth/SignOutButton';
import { getSession, homeFor } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Account suspended' };

export default async function SuspendedPage() {
  const session = await getSession();
  if (session && session.profile.account_status !== 'suspended') redirect(homeFor(session.profile));
  return (
    <AuthFrame title="This account is suspended" intro="Access to this DAZUVO account has been suspended by an administrator. Your data hasn’t been deleted.">
      <div className="stack">
        <p className="muted small">If you think this is a mistake, contact the person who manages your access.</p>
        {session && <SignOutButton />}
      </div>
    </AuthFrame>
  );
}
