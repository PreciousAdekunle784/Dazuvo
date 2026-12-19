import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthFrame } from '@/features/auth/AuthFrame';
import { SignOutButton } from '@/features/auth/SignOutButton';
import { MfaChallengeForm } from '@/features/account/SecurityForms';
import { getAuth } from '@/server/auth/session';
import { safeNext } from '@/server/security/request';

export const metadata: Metadata = { title: 'Two-step verification' };

export default async function MfaPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const auth = await getAuth();
  if (!auth) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!auth.mfaPending) redirect(next);
  return (
    <AuthFrame title="Enter your code" intro="Your account uses two-step verification. Open your authenticator app and enter the 6-digit code for DAZUVO.">
      <div className="stack">
        <MfaChallengeForm next={next} />
        <p className="muted small">Lost access to your authenticator app? A DAZUVO administrator can reset two-step verification for your account once they’ve confirmed it’s you.</p>
        <SignOutButton className="btn btn--quiet btn--sm" label="Sign out" />
      </div>
    </AuthFrame>
  );
}
