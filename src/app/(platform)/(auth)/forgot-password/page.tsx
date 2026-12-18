import type { Metadata } from 'next';
import { AuthFrame } from '@/features/auth/AuthFrame';
import { ForgotForm } from '@/features/auth/forms';
import { Notice } from '@/ui/Feedback';

export const metadata: Metadata = { title: 'Reset your password' };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <AuthFrame
      title="Reset your password"
      intro="Enter the email for your account and we’ll send you a link to choose a new password."
      foot={
        <>
          Remembered it?{' '}
          <a className="link" href="/login">
            Sign in
          </a>
        </>
      }
    >
      <div className="stack">
        {sp.error && <Notice tone="error">That reset link has expired or has already been used. Request a new one below.</Notice>}
        <ForgotForm />
      </div>
    </AuthFrame>
  );
}
