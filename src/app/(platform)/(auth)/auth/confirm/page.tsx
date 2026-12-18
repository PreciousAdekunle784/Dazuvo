import type { Metadata } from 'next';
import { AuthFrame, JourneyAside } from '@/features/auth/AuthFrame';
import { confirmEmailLinkAction } from '@/features/auth/actions';
import { SubmitButton } from '@/ui/Form';

export const metadata: Metadata = { title: 'Confirm' };

const copy: Record<string, { title: string; intro: string; cta: string }> = {
  recovery: { title: 'Reset your password', intro: 'Continue to choose a new password for your account.', cta: 'Continue' },
  email_change: { title: 'Confirm your new email', intro: 'Confirm to start using this address for your account.', cta: 'Confirm new email' },
  default: { title: 'Confirm your email', intro: 'One more step: confirm that this address is yours to finish creating your account.', cta: 'Confirm email' },
};

/** Email links open this page; nothing happens until the button is pressed. */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const type = sp.type ?? 'email';
  const c = copy[type] ?? copy.default;
  if (!sp.token_hash) {
    return (
      <AuthFrame title="This link is incomplete" intro="Open the link from your email again, or request a new one.">
        <a className="btn btn--secondary" href="/verify">
          Request a new link
        </a>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title={c.title} intro={c.intro} aside={<JourneyAside current={type === 'recovery' ? 0 : 2} />}>
      <form action={confirmEmailLinkAction}>
        <input type="hidden" name="token_hash" value={sp.token_hash.slice(0, 200)} />
        <input type="hidden" name="type" value={type} />
        {sp.next && <input type="hidden" name="next" value={sp.next} />}
        <SubmitButton className="btn btn--primary btn--lg btn--block" pendingLabel="Confirming…">
          {c.cta}
        </SubmitButton>
      </form>
    </AuthFrame>
  );
}
