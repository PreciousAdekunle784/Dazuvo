import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { getBusinessContext } from '@/server/context/businessContext';
import { Notice } from '@/ui/Feedback';
import { firstName, relativeTime } from '@/lib/format';
import { listConversations } from '@/features/intelligence/queries';
import { summariseContext } from '@/features/intelligence/context';
import { Welcome } from '@/features/intelligence/Welcome';
import { cookies } from 'next/headers';
import { greetingFor, hourIn } from '@/lib/greeting';

export const metadata: Metadata = { title: 'Intelligence' };

type Search = { welcome?: string; joined?: string; created?: string; deleted?: string; q?: string; mode?: string };

export default async function HomePage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { supabase, profile, workspace } = await requireWorkspace();
  const ws = workspace.id;

  const [context, conversations, projects, files, jar] = await Promise.all([
    getBusinessContext(supabase, ws),
    listConversations(supabase, ws, { limit: 4 }),
    supabase.from('projects').select('id, name, updated_at').eq('workspace_id', ws).in('status', ['active', 'planned']).order('updated_at', { ascending: false }).limit(3),
    supabase.from('assets').select('id, file_name, created_at').eq('workspace_id', ws).eq('status', 'ready').neq('kind', 'chat_attachment').order('created_at', { ascending: false }).limit(3),
    cookies(),
  ]);
  const name = firstName(profile.full_name, '');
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
      greeting={hour === null ? (name ? `Hello, ${name}.` : 'Hello.') : greetingFor(hour, name)}
      returning={jar.get('dz_welcomed')?.value === '1'}
      workspaceName={workspace.name}
      context={summariseContext(context)}
      notice={notice}
      setup={profile.onboarding_completed_at ? null : { step: Math.min(Math.max(profile.onboarding_step, 1), 5) }}
      initialText={sp.q?.slice(0, 2000)}
      initialMode={sp.mode === 'research' ? 'research' : 'chat'}
      recent={{
        conversations: conversations.map((c) => ({ id: c.id, title: c.title, when: relativeTime(c.lastMessageAt) })),
        projects: (projects.data ?? []).map((p) => ({ id: p.id, name: p.name, when: relativeTime(p.updated_at) })),
        files: (files.data ?? []).map((f) => ({ id: f.id, name: f.file_name, when: relativeTime(f.created_at) })),
      }}
    />
  );
}
