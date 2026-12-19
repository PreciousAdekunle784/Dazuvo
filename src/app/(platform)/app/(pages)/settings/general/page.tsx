import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { SetBlock } from '@/ui/Settings';
import { GeneralForm } from '@/features/account/PreferenceForms';
import { regionOptions, timeZones } from '@/lib/regions';

export const metadata: Metadata = { title: 'General settings' };

export default async function GeneralSettings() {
  const { profile } = await requireWorkspace();
  const zones = timeZones();
  return (
    <SetBlock id="general" title="General" lead="Language, where you are, and how dates and times are written.">
      <GeneralForm
        regions={regionOptions()}
        zones={zones}
        initial={{
          locale: profile.locale,
          region: profile.region ?? '',
          timezone: profile.timezone && zones.includes(profile.timezone) ? profile.timezone : 'UTC',
          date_format: profile.date_format === 'mdy' || profile.date_format === 'ymd' ? profile.date_format : 'dmy',
          time_format: profile.time_format === '12h' ? '12h' : '24h',
        }}
      />
    </SetBlock>
  );
}
