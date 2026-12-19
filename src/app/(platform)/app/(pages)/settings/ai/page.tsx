import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { loadCatalog } from '@/server/ai/provider';
import { SetBlock } from '@/ui/Settings';
import { AiPrefsForm } from '@/features/settings/Forms';
import { asLength, asStyle } from '@/lib/replyStyle';

export const metadata: Metadata = { title: 'AI preferences' };

export default async function AiSettings() {
  const { supabase, profile, workspace } = await requireWorkspace();
  const ai = await loadCatalog(supabase, profile);
  return (
    <SetBlock
      id="ai-prefs"
      title="AI preferences"
      lead={
        ai.connected
          ? `How DAZUVO answers you. The models offered are the ones ${workspace.name}’s plan includes.`
          : 'DAZUVO’s AI isn’t connected yet, so there are no models to choose. Your reply preferences are kept for when it is.'
      }
    >
      <AiPrefsForm catalog={ai} style={asStyle(profile.response_style)} length={asLength(profile.response_length)} brain={profile.brain_default} />
    </SetBlock>
  );
}
