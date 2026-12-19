import { redirect } from 'next/navigation';

/** Old links (`?tab=…`) still land in the right place. */
const OLD_TABS: Record<string, string> = {
  account: '/app/profile',
  security: '/app/settings/security',
  ai: '/app/settings/ai',
  workspace: '/app/workspace/overview',
  workspaces: '/app/workspace/overview',
  api: '/app/workspace/api',
  usage: '/app/settings/billing',
};

export default async function SettingsIndex({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  // Email-change confirmations come back here; the profile shows the result.
  if (sp.email) redirect(`/app/profile?email=${encodeURIComponent(sp.email)}`);
  redirect((sp.tab && OLD_TABS[sp.tab]) || '/app/settings/general');
}
