import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthFrame } from '@/features/auth/AuthFrame';
import { LoginForm } from '@/features/auth/forms';
import { Notice } from '@/ui/Feedback';
import { getAuth, getSession, homeFor } from '@/server/auth/session';
import { safeNext } from '@/server/security/request';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const session = await getSession();
  const next = sp.next ? safeNext(sp.next) : undefined;
  if (session) redirect(session.profile.account_status === 'active' ? (next ?? '/app') : homeFor(session.profile));
  if (!session && (await getAuth())?.mfaPending) redirect(next ? `/mfa?next=${encodeURIComponent(next)}` : '/mfa');

  return (
    <AuthFrame
      title="Sign in"
      intro="Welcome back. Sign in to your DAZUVO workspace."
      foot={
        <>
          New to DAZUVO?{' '}
          <a className="link" href={next?.startsWith('/join/') ? `/register?next=${encodeURIComponent(next)}` : '/register'}>
            Create an account
          </a>
        </>
      }
    >
      <div className="stack">
        {sp.reset && <Notice tone="success">Your password was changed. Sign in with your new password.</Notice>}
        {sp.expired && <Notice tone="warn">Your session ended. Sign in again to continue.</Notice>}
        {sp.signedout && <Notice>You’ve signed out.</Notice>}
        {sp.deleted && <Notice tone="success">Your account and the workspaces you owned alone have been deleted.</Notice>}
        {next?.startsWith('/join/') && <Notice>Sign in to accept your team invitation. New to DAZUVO? Create an account with the invited email address.</Notice>}
        {sp.error && <Notice tone="error">That sign-in link didn’t work. Sign in with your email and password.</Notice>}
        <LoginForm next={next} email={sp.email?.slice(0, 320)} />
      </div>
    </AuthFrame>
  );
}
