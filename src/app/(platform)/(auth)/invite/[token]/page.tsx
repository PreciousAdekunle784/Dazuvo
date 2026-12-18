import { redirect } from 'next/navigation';

/** Invitation links land here and continue to registration with the token applied. */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  redirect(`/register?invite=${encodeURIComponent(token.slice(0, 128))}`);
}
