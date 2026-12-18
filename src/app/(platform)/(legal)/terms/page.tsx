import type { Metadata } from 'next';
import { LegalPage } from '@/features/auth/LegalPage';
import { TERMS_VERSION } from '@/lib/validation';

export const metadata: Metadata = { title: 'Terms', robots: { index: true, follow: true } };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use">
      <p className="faint mono">Version {TERMS_VERSION}</p>
      <p>These terms cover your use of DAZUVO during early access. By creating an account you agree to them.</p>
      <h2>Your account</h2>
      <p>You’re responsible for keeping your password secure and for activity under your account. Give accurate information when you register and keep your email address up to date.</p>
      <h2>Early access</h2>
      <p>DAZUVO is in early access. Features are added and changed often, some capabilities are marked as not yet available, and access may be limited or paused. We may waitlist, suspend or close accounts that misuse the service.</p>
      <h2>Your content</h2>
      <p>You keep ownership of the business information and files you add. You give us permission to store and process them only to provide the service to you and your workspace.</p>
      <h2>Acceptable use</h2>
      <ul>
        <li>Don’t try to access workspaces or data you haven’t been given access to.</li>
        <li>Don’t upload content you don’t have the right to use, or anything unlawful.</li>
        <li>Don’t interfere with the service or attempt to bypass its limits.</li>
      </ul>
      <h2>Changes</h2>
      <p>We’ll tell you about material changes to these terms by email or in the product before they take effect.</p>
    </LegalPage>
  );
}
