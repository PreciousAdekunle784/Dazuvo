import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { getBusinessContext } from '@/server/context/businessContext';
import { Notice } from '@/ui/Feedback';
import { firstName } from '@/lib/format';
import { summariseContext } from '@/features/intelligence/context';
import { Welcome } from '@/features/intelligence/Welcome';
import { cookies } from 'next/headers';
import { greetingFor, hourIn } from '@/lib/greeting';

export const metadata: Metadata = { title: 'Intelligence' };

type Search = { welcome?: string; joined?: string; created?: string; deleted?: string; q?: string; mode?: string };

export default async function HomePage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { supabase, profile, workspace } = await requireWorkspace();
  const [context, jar] = await Promise.all([getBusinessContext(supabase, workspace.id), cookies()]);
  const name = profile.display_name?.trim() || profile.first_name?.trim() || firstName(profile.full_name, '');
  const hour = hourIn(jar.get('dz_tz')?.value);

  const notice = sp.welcome ? (
    <Notice tone="success" title="Setup complete.">
      Your Business Brain is ready. Everything you add to it gives DAZUVO more to work from.
    </Notice>
  ) : sp.joined ? (
    <Notice tone="success" title={`You’ve joined ${workspace.name}.`}>
      You share its Business Brain, projects and files with the rest of the team. Your conversations stay private to you.
    </Notice>
  ) : sp.created ? (
    <Notice tone="success" title={`${workspace.name} is ready.`}>
      It starts with an empty Business Brain. Fill it in to give future work its context.
    </Notice>
  ) : sp.deleted ? (
    <Notice tone="success" title="Conversation deleted." />
  ) : null;

  return (
    <Welcome
      name={name}
      greeting={hour === null ? (name ? `Hello, ${name}` : 'Hello') : greetingFor(hour, name)}
      returning={jar.get('dz_welcomed')?.value === '1'}
      context={summariseContext(context)}
      notice={notice}
      initialText={sp.q?.slice(0, 2000)}
      initialMode={sp.mode === 'research' ? 'research' : 'chat'}
    />
  );
}
