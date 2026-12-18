import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthFrame, JourneyAside } from '@/features/auth/AuthFrame';
import { ResendForm } from '@/features/auth/forms';
import { Notice } from '@/ui/Feedback';
import { getSession, homeFor } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Confirm your email' };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const session = await getSession();
  if (session && session.profile.account_status !== 'pending_verification') redirect(homeFor(session.profile));
  const email = sp.email?.slice(0, 320);

  const linkError = sp.error === 'link';
  return (
    <AuthFrame
      eyebrow="Step 2 of 4"
      title={linkError ? 'That link didn’t work' : 'Check your inbox'}
      intro={
        linkError
          ? 'The confirmation link has expired or has already been used. Send yourself a new one below.'
          : email
            ? <>We sent a confirmation link to <strong>{email}</strong>. Open it to confirm your email. The link expires in 1 hour.</>
            : 'We sent you a confirmation link. Open it to confirm your email. The link expires in 1 hour.'
      }
      aside={<JourneyAside current={2} />}
      foot={
        <>
          Wrong address?{' '}
          <a className="link" href="/register">
            Start again
          </a>{' '}
          ·{' '}
          <a className="link" href="/login">
            Sign in
          </a>
        </>
      }
    >
      <div className="stack">
        {sp.unverified && <Notice tone="warn">Confirm your email before signing in. Use the link we sent, or request a new one.</Notice>}
        {!linkError && (
          <p className="muted small">
            Can’t find it? Check spam or promotions folders. It comes from DAZUVO with the subject “Confirm your email for DAZUVO”.
          </p>
        )}
        <ResendForm email={email} />
      </div>
    </AuthFrame>
  );
}
