import type { Metadata } from 'next';
import { AuthFrame } from '@/features/auth/AuthFrame';
import { acceptTeamInviteAction } from '@/features/team/actions';
import { SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import { requireActiveUser } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Join a workspace' };

const ERRORS: Record<string, string> = {
  invitation_used: 'This invitation has already been used.',
  invitation_expired: 'This invitation has expired. Ask for a new one.',
  invitation_wrong_account: 'This invitation was sent to a different email address. Sign in with that address to accept it.',
  invitation_invalid: 'This invitation isn’t valid. It may have been withdrawn.',
};

export default async function JoinPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const { profile } = await requireActiveUser(`/join/${token}`);
  return (
    <AuthFrame title="Join a workspace" intro={<>You’re signed in as <strong>{profile.email}</strong>. Accept to join the workspace you were invited to.</>}>
      <div className="stack">
        {error && <Notice tone="error">{ERRORS[error] ?? ERRORS.invitation_invalid}</Notice>}
        <form action={acceptTeamInviteAction}>
          <input type="hidden" name="token" value={token.slice(0, 128)} />
          <SubmitButton className="btn btn--primary btn--lg btn--block" pendingLabel="Joining…">
            Accept invitation
          </SubmitButton>
        </form>
        <a className="btn btn--quiet" href="/app">
          Not now
        </a>
      </div>
    </AuthFrame>
  );
}
