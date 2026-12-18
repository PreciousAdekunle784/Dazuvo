'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser, requireWorkspace } from '@/server/auth/session';
import { getAiProvider } from '@/server/ai/provider';

/** Switch workspace. The database trigger rejects workspaces the user isn't in. */
export async function switchWorkspaceAction(formData: FormData) {
  const id = z.uuid().safeParse(formData.get('workspaceId'));
  const { supabase, profile } = await requireActiveUser();
  if (id.success) await supabase.from('profiles').update({ current_workspace_id: id.data }).eq('id', profile.id);
  revalidatePath('/app', 'layout');
  redirect('/app');
}

export type SearchHit = { type: 'project' | 'knowledge' | 'offering' | 'audience' | 'asset'; id: string; title: string; detail?: string; href: string };

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Searches the current workspace. RLS limits every query to the user's workspaces. */
export async function searchWorkspaceAction(query: string): Promise<SearchHit[]> {
  const q = String(query ?? '').trim().slice(0, 80);
  if (q.length < 2) return [];
  const { supabase, workspace } = await requireWorkspace();
  const like = `%${escapeLike(q)}%`;
  // PostgREST "or" filters are a mini-language: keep only characters that can't change its structure.
  const orLike = `%${escapeLike(q.replace(/[,()"'\\:]/g, ' '))}%`;
  const ws = workspace.id;
  const [projects, knowledge, offerings, audiences, assets] = await Promise.all([
    supabase.from('projects').select('id, name, status').eq('workspace_id', ws).ilike('name', like).limit(5),
    supabase.from('knowledge_items').select('id, title, kind').eq('workspace_id', ws).or(`title.ilike.${orLike},body.ilike.${orLike}`).limit(5),
    supabase.from('offerings').select('id, name').eq('workspace_id', ws).ilike('name', like).limit(5),
    supabase.from('audience_segments').select('id, name').eq('workspace_id', ws).ilike('name', like).limit(5),
    supabase.from('assets').select('id, file_name, kind').eq('workspace_id', ws).eq('status', 'ready').ilike('file_name', like).limit(5),
  ]);
  return [
    ...(projects.data ?? []).map((p) => ({ type: 'project' as const, id: p.id, title: p.name, detail: p.status.replace('_', ' '), href: `/app/projects/${p.id}` })),
    ...(knowledge.data ?? []).map((k) => ({ type: 'knowledge' as const, id: k.id, title: k.title, detail: k.kind, href: `/app/brain?tab=knowledge#k-${k.id}` })),
    ...(offerings.data ?? []).map((o) => ({ type: 'offering' as const, id: o.id, title: o.name, detail: 'Product or service', href: `/app/brain?tab=offerings#o-${o.id}` })),
    ...(audiences.data ?? []).map((a) => ({ type: 'audience' as const, id: a.id, title: a.name, detail: 'Audience', href: `/app/brain?tab=audience#a-${a.id}` })),
    ...(assets.data ?? []).map((a) => ({ type: 'asset' as const, id: a.id, title: a.file_name, detail: 'File', href: `/app/assets#f-${a.id}` })),
  ];
}

export type AskResult = { ok: true; text: string } | { ok: false; reason: 'not_configured' | 'provider_error'; message: string };

/** The assistant entry point. Without a configured provider it says so; nothing is sent. */
export async function askAssistantAction(prompt: string): Promise<AskResult> {
  await requireWorkspace();
  const p = String(prompt ?? '').trim().slice(0, 2000);
  const provider = getAiProvider();
  if (!provider.configured) {
    return { ok: false, reason: 'not_configured', message: 'The AI assistant isn’t connected in this version of DAZUVO, so your request wasn’t sent anywhere.' };
  }
  const result = await provider.generate({ messages: [{ role: 'user', content: p }] });
  return result.ok ? { ok: true, text: result.text } : { ok: false, reason: result.reason, message: result.message };
}
