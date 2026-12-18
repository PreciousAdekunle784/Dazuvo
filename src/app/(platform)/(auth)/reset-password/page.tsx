import type { Metadata } from 'next';
import { AuthFrame } from '@/features/auth/AuthFrame';
import { ResetForm } from '@/features/auth/forms';
import { getSession } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Choose a new password' };

export default async function ResetPasswordPage() {
  const session = await getSession();
  if (!session) {
    return (
      <AuthFrame title="This reset link has expired" intro="Password reset links work once and expire after an hour. Request a new one to continue.">
        <a className="btn btn--primary" href="/forgot-password">
          Request a new link
        </a>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title="Choose a new password" intro={<>For <strong>{session.profile.email}</strong>. Saving it signs you out on every other device.</>}>
      <ResetForm />
    </AuthFrame>
  );
}
