import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireWorkspace } from '@/server/auth/session';
import { getBusinessContext } from '@/server/context/businessContext';
import { getConversation } from '@/features/intelligence/queries';
import { summariseContext } from '@/features/intelligence/context';
import { ConversationView } from '@/features/intelligence/ConversationView';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { supabase, workspace } = await requireWorkspace();
  const c = await getConversation(supabase, workspace.id, id);
  return { title: c?.title ?? 'Conversation' };
}

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, workspace } = await requireWorkspace();
  const [conversation, context, projects] = await Promise.all([
    getConversation(supabase, workspace.id, id),
    getBusinessContext(supabase, workspace.id),
    supabase.from('projects').select('id, name').eq('workspace_id', workspace.id).neq('status', 'archived').order('updated_at', { ascending: false }).limit(100),
  ]);
  if (!conversation) notFound();
  return <ConversationView key={conversation.id} conversation={conversation} context={summariseContext(context)} projects={projects.data ?? []} />;
}
