import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthFrame } from '@/features/auth/AuthFrame';
import { RegisterForm } from '@/features/auth/RegisterForm';
import { Notice } from '@/ui/Feedback';
import { createClient } from '@/server/supabase/server';
import { getSession, homeFor } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Create your account' };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const session = await getSession();
  if (session) redirect(homeFor(session.profile));

  const supabase = await createClient();
  const { data } = await supabase.rpc('get_registration_policy');
  const policy = Array.isArray(data) ? data[0] : data;
  const invite = sp.invite && sp.invite.length <= 128 ? sp.invite : undefined;
  let inviteStatus: string | null = null;
  if (invite) {
    const { data: s } = await supabase.rpc('check_invitation', { p_token: invite });
    inviteStatus = s ?? 'not_found';
  }
  const email = typeof sp.email === 'string' ? sp.email.slice(0, 320) : undefined;
  const join = sp.next && /^\/join\/[\w-]{16,128}$/.test(sp.next) ? sp.next : undefined;
  const foot = (
    <>
      Already have an account?{' '}
      <a className="link" href="/login">
        Sign in
      </a>
    </>
  );

  if (!policy || !policy.registration_enabled) {
    return (
      <AuthFrame title="Registration is closed" intro="We aren’t accepting new accounts right now. Check back soon." foot={foot}>
        <a className="btn btn--secondary" href="/">
          Back to the homepage
        </a>
      </AuthFrame>
    );
  }

  const inviteValid = inviteStatus === 'valid';
  if (join) {
    return (
      <AuthFrame eyebrow="Team invitation" title="Create your account" intro="Register with the email address your invitation was sent to. After you confirm it, you’ll join the workspace." foot={foot}>
        <RegisterForm email={email} next={join} />
      </AuthFrame>
    );
  }

  if (policy.mode === 'invite_only' && !inviteValid) {
    return (
      <AuthFrame
        eyebrow="Invite-only"
        title={invite ? 'This invitation can’t be used' : 'DAZUVO is invite-only right now'}
        intro={
          invite
            ? inviteMessage(inviteStatus)
            : 'You need an invitation link to create an account. If someone invited you, open the link from their email.'
        }
        foot={foot}
      >
        <a className="btn btn--secondary" href="/">
          Back to the homepage
        </a>
      </AuthFrame>
    );
  }

  const intro =
    policy.mode === 'controlled' && !inviteValid
      ? 'Early access is open in stages. After you confirm your email you’ll either get in straight away or join the waitlist, depending on available places.'
      : 'After you confirm your email you can set up your workspace straight away.';

  return (
    <AuthFrame eyebrow={inviteValid ? 'You’re invited' : 'Early access'} title="Create your account" intro={intro} foot={foot}>
      <div className="stack">
        {invite && !inviteValid && <Notice tone="warn">{inviteMessage(inviteStatus)} You can still register without it.</Notice>}
        {inviteValid && <Notice tone="success">Your invitation is valid. It will be applied to this account.</Notice>}
        <RegisterForm email={email} invite={inviteValid ? invite : undefined} />
      </div>
    </AuthFrame>
  );
}

function inviteMessage(status: string | null) {
  switch (status) {
    case 'expired':
      return 'This invitation has expired.';
    case 'revoked':
      return 'This invitation has been withdrawn.';
    case 'exhausted':
      return 'This invitation has already been used.';
    default:
      return 'This invitation link isn’t recognised.';
  }
}
