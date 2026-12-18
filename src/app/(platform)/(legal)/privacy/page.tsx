import type { Metadata } from 'next';
import { LegalPage } from '@/features/auth/LegalPage';

export const metadata: Metadata = { title: 'Privacy Policy', robots: { index: true, follow: true } };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy">
      <p>This explains what DAZUVO collects during early access and why.</p>
      <h2>What we collect</h2>
      <ul>
        <li>Account details: your name, email address, password (stored only as a secure hash by our authentication provider) and professional role.</li>
        <li>Workspace content: the business, audience, brand and marketing information you enter, and files you upload.</li>
        <li>Security records: sign-in events, account status changes and an audit log of administrative actions.</li>
      </ul>
      <h2>How we use it</h2>
      <p>To run your account and workspace, to send account email (confirmation, password reset, invitations, waitlist and security notices) and to keep the service secure. We don’t sell your data.</p>
      <h2>Who can see it</h2>
      <p>Workspace content is visible only to members of that workspace. Platform administrators can see account and workspace membership details to manage access, but not your Business Brain content.</p>
      <h2>Where it’s stored</h2>
      <p>Data is stored with our infrastructure providers (database, authentication, file storage and email delivery). Files are private and served through short-lived links.</p>
      <h2>Your choices</h2>
      <p>You can update your details in Settings. To delete your account and data, contact us and we’ll process the request.</p>
    </LegalPage>
  );
}
