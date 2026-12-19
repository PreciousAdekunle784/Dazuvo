import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { SetBlock } from '@/ui/Settings';
import { AppearanceForm } from '@/features/account/PreferenceForms';
import { asDensity, asTheme } from '@/lib/appearance';

export const metadata: Metadata = { title: 'Appearance' };

export default async function AppearanceSettings() {
  const { profile } = await requireWorkspace();
  return (
    <SetBlock id="appearance" title="Appearance" lead="Changes apply as you choose them.">
      <AppearanceForm initial={{ theme: asTheme(profile.theme), density: asDensity(profile.density), motion: profile.motion === 'reduce' ? 'reduce' : 'system' }} />
    </SetBlock>
  );
}
