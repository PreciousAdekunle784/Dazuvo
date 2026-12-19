import { PageHead } from '@/ui/Feedback';
import { ConsoleNav, type ConsoleGroup } from '@/features/account/ConsoleNav';

const GROUPS: ConsoleGroup[] = [
  {
    label: 'Preferences',
    items: [
      { href: '/app/settings/general', label: 'General' },
      { href: '/app/settings/appearance', label: 'Appearance' },
      { href: '/app/settings/ai', label: 'AI preferences' },
      { href: '/app/settings/notifications', label: 'Notifications' },
    ],
  },
  {
    label: 'Account',
    items: [
      { href: '/app/settings/security', label: 'Security' },
      { href: '/app/settings/privacy', label: 'Privacy & data' },
      { href: '/app/settings/connections', label: 'Connected apps' },
    ],
  },
  {
    label: 'Plan',
    items: [{ href: '/app/settings/billing', label: 'Usage & billing' }],
  },
];

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHead eyebrow="Account" title="Settings">
        How DAZUVO looks and behaves for you, how your account is secured, and your plan.
      </PageHead>
      <div className="console">
        <ConsoleNav label="Settings sections" groups={GROUPS} />
        <div className="console__body">{children}</div>
      </div>
    </>
  );
}
