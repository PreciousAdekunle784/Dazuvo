import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { SetBlock, SetRow } from '@/ui/Settings';
import { NotificationForm } from '@/features/account/NotificationForm';

export const metadata: Metadata = { title: 'Notifications' };

/* The emails DAZUVO actually sends (src/server/email/notify.ts and Supabase Auth). */
const EMAILS: [string, string][] = [
  ['Account and sign-in', 'Confirming your email address, resetting your password and confirming a change of address.'],
  ['Access', 'When your access is granted, if your account is suspended or made active again, and if someone tries to register with your address.'],
  ['Team invitations', 'When someone invites you to their workspace.'],
];

export default async function NotificationSettings() {
  const { profile } = await requireWorkspace();
  return (
    <>
      <SetBlock id="email" title="Email" lead={<>Sent to {profile.email}. These are about your account’s access and security, so they can’t be turned off. DAZUVO doesn’t send marketing email.</>}>
        {EMAILS.map(([t, d]) => (
          <SetRow key={t} title={t} desc={d}>
            <span className="pill pill--plain">Always sent</span>
          </SetRow>
        ))}
      </SetBlock>
      <SetBlock id="in-app" title="In DAZUVO">
        <NotificationForm usagePopups={profile.usage_popups} />
      </SetBlock>
    </>
  );
}
