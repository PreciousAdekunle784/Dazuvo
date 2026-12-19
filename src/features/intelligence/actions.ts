'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireWorkspace } from '@/server/auth/session';
import { loadCatalog } from '@/server/ai/provider';
import { AUTO, capabilitiesFor, findModel, selectionAvailable, selectionLocked } from '@/lib/ai';
import { lockedModelMessage } from '@/server/billing/entitlements';
import { consume } from '@/server/security/rateLimit';
import { checkWorkspaceQuota } from '@/server/ai/usage';
import { chatEstimate, reserveCredits } from '@/server/billing/credits';
import { createAdminClient } from '@/server/supabase/admin';
import { searchConversations, titleFrom, type ConversationSummary } from './queries';

const sendSchema = z.object({
  conversationId: z.uuid().optional(),
  content: z.string().trim().min(1, 'Write a message first.').max(20000, 'Messages can be up to 20,000 characters.'),
  mode: z.enum(['chat', 'research']).default('chat'),
  useBrain: z.boolean().default(true),
  attachmentIds: z.array(z.uuid()).max(10).default([]),
  projectId: z.uuid().optional(),
  /** 'auto' or a model id from the registry. */
  selection: z.union([z.literal(AUTO), z.uuid()]).optional(),
});

const selectionSchema = z.union([z.literal(AUTO), z.uuid()]);

export type SendResult =
  | { ok: true; conversationId: string; messageId: string }
  | { ok: false; message: string; code?: 'model_unavailable' | 'usage_limit_reached'; usage?: { reason: string; resetsAt: string | null } };

/**
 * Saves the person's message (starting a conversation if needed). The reply
 * is then streamed from /api/conversations/:id/reply. Nothing is saved when
 * no AI provider is connected: there would be nothing to answer it.
 */
export async function sendMessageAction(input: z.input<typeof sendSchema>): Promise<SendResult> {
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'That message can’t be sent.' };
  const { content, attachmentIds, projectId } = parsed.data;
  const { supabase, workspace, profile } = await requireWorkspace();
  const catalog = await loadCatalog(supabase, profile);
  if (!catalog.connected) return { ok: false, message: 'DAZUVO’s AI isn’t connected yet, so this message wasn’t sent.' };

  // The model: what the person picked, else the conversation's current choice, else their default.
  let selection = parsed.data.selection;
  if (!selection && parsed.data.conversationId) {
    const { data: c } = await supabase.from('conversations').select('model_selection').eq('id', parsed.data.conversationId).maybeSingle();
    selection = c?.model_selection;
  }
  selection ??= catalog.initialSelection;
  if (!selectionAvailable(catalog, selection)) {
    const name = findModel(catalog, selection)?.name;
    if (name && selectionLocked(catalog, selection)) return { ok: false, code: 'model_unavailable', message: lockedModelMessage(name) };
    return { ok: false, code: 'model_unavailable', message: `${name ?? (selection === AUTO ? 'DAZUVO Auto' : 'That model')} isn’t available right now. Choose another model.` };
  }
  const caps = capabilitiesFor(catalog, selection);
  const mode = parsed.data.mode === 'research' && caps.webSearch ? 'research' : 'chat';
  if (attachmentIds.length && !caps.attachments) return { ok: false, message: 'The selected model can’t read attached files. Choose another model or remove the files.' };
  // A workspace at its monthly AI limit can't be answered, so the message isn't saved.
  const admin = createAdminClient();
  if (admin) {
    const quota = await checkWorkspaceQuota(admin, workspace.id);
    if (!quota.ok) return { ok: false, message: quota.message };
    // Nor one whose allowance is spent: checked without holding anything (the reply holds the credits).
    const check = await reserveCredits(admin, {
      workspaceId: workspace.id,
      userId: profile.id,
      modelId: selection === AUTO ? null : selection,
      kind: 'chat',
      estimate: chatEstimate(content.length, { images: attachmentIds.length }),
      requestId: `check:${profile.id}`,
      dryRun: true,
    });
    if (!check.ok) return { ok: false, message: check.message, ...(check.code === 'usage_limit_reached' && { code: check.code, usage: { reason: check.reason, resetsAt: check.resetsAt } }) };
  }
  if (!(await consume('ai', profile.id))) return { ok: false, message: 'You’re sending messages very quickly. Wait a minute, then try again.' };

  let conversationId = parsed.data.conversationId;
  if (conversationId) {
    const { data: c } = await supabase.from('conversations').select('id').eq('id', conversationId).eq('workspace_id', workspace.id).maybeSingle();
    if (!c) return { ok: false, message: 'That conversation wasn’t found.' };
    const { data: busy } = await supabase
      .from('messages')
      .select('id')
      .eq('conversation_id', conversationId)
      .eq('status', 'streaming')
      .gt('updated_at', new Date(Date.now() - 2 * 60_000).toISOString())
      .limit(1);
    if (busy?.length) return { ok: false, message: 'DAZUVO is still replying. Wait for it to finish, or stop it.' };
    if (parsed.data.selection) await supabase.from('conversations').update({ model_selection: selection }).eq('id', conversationId);
  } else {
    const { data: c, error } = await supabase
      .from('conversations')
      .insert({
        workspace_id: workspace.id,
        created_by: profile.id,
        title: titleFrom(content),
        mode,
        use_brain: parsed.data.useBrain,
        project_id: projectId ?? null,
        model_selection: selection,
      })
      .select('id')
      .single();
    if (error || !c) return { ok: false, message: 'The conversation couldn’t be started. Try again.' };
    conversationId = c.id;
  }

  const { data: msg, error: msgError } = await supabase
    .from('messages')
    .insert({ conversation_id: conversationId, role: 'user', content })
    .select('id')
    .single();
  if (msgError || !msg) return { ok: false, message: 'Your message couldn’t be saved. Try again.' };

  if (attachmentIds.length) {
    const { error: attError } = await supabase.from('message_attachments').insert(attachmentIds.map((asset_id) => ({ message_id: msg.id, asset_id })));
    if (attError) return { ok: false, message: 'One of the files couldn’t be attached. Remove it and try again.' };
  }
  revalidatePath('/app', 'layout');
  return { ok: true, conversationId, messageId: msg.id };
}

const idSchema = z.uuid();

async function ownConversation(id: string) {
  if (!idSchema.safeParse(id).success) return null;
  const ctx = await requireWorkspace();
  const { data } = await ctx.supabase.from('conversations').select('id').eq('id', id).eq('workspace_id', ctx.workspace.id).maybeSingle();
  return data ? ctx : null;
}

export type SimpleResult = { ok: true } | { ok: false; message: string };

export async function renameConversationAction(id: string, title: string): Promise<SimpleResult> {
  const t = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return { ok: false, message: 'Give the conversation a name.' };
  if (t.length > 120) return { ok: false, message: 'Names can be up to 120 characters.' };
  const ctx = await ownConversation(id);
  if (!ctx) return { ok: false, message: 'That conversation wasn’t found.' };
  const { error } = await ctx.supabase.from('conversations').update({ title: t }).eq('id', id);
  if (error) return { ok: false, message: 'The name couldn’t be saved.' };
  revalidatePath('/app', 'layout');
  return { ok: true };
}

export async function setSavedAction(id: string, saved: boolean): Promise<SimpleResult> {
  const ctx = await ownConversation(id);
  if (!ctx) return { ok: false, message: 'That conversation wasn’t found.' };
  await ctx.supabase.from('conversations').update({ saved_at: saved ? new Date().toISOString() : null }).eq('id', id);
  revalidatePath('/app', 'layout');
  return { ok: true };
}

export async function setArchivedAction(id: string, archived: boolean): Promise<SimpleResult> {
  const ctx = await ownConversation(id);
  if (!ctx) return { ok: false, message: 'That conversation wasn’t found.' };
  await ctx.supabase.from('conversations').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id);
  revalidatePath('/app', 'layout');
  return { ok: true };
}

export async function setUseBrainAction(id: string, useBrain: boolean): Promise<SimpleResult> {
  const ctx = await ownConversation(id);
  if (!ctx) return { ok: false, message: 'That conversation wasn’t found.' };
  await ctx.supabase.from('conversations').update({ use_brain: useBrain }).eq('id', id);
  revalidatePath(`/app/c/${id}`);
  return { ok: true };
}

export async function setConversationProjectAction(id: string, projectId: string | null): Promise<SimpleResult> {
  if (projectId && !idSchema.safeParse(projectId).success) return { ok: false, message: 'That project wasn’t found.' };
  const ctx = await ownConversation(id);
  if (!ctx) return { ok: false, message: 'That conversation wasn’t found.' };
  const { error } = await ctx.supabase.from('conversations').update({ project_id: projectId }).eq('id', id);
  if (error) return { ok: false, message: 'That project wasn’t found in this workspace.' };
  revalidatePath(`/app/c/${id}`);
  return { ok: true };
}

export async function deleteConversationAction(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  const ctx = await ownConversation(id);
  if (ctx) await ctx.supabase.from('conversations').delete().eq('id', id);
  revalidatePath('/app', 'layout');
  const back = String(formData.get('back') ?? '');
  redirect(back.startsWith('/app/intelligence') || back.startsWith('/app/research') ? `${back}${back.includes('?') ? '&' : '?'}deleted=1` : '/app?deleted=1');
}

/** Deletes one of the caller's conversations from a list (the sidebar), without leaving the page. */
export async function removeConversationAction(id: string): Promise<SimpleResult> {
  const ctx = await ownConversation(String(id ?? ''));
  if (!ctx) return { ok: false, message: 'That conversation wasn’t found.' };
  const { error } = await ctx.supabase.from('conversations').delete().eq('id', id);
  if (error) return { ok: false, message: 'The conversation couldn’t be deleted. Try again.' };
  revalidatePath('/app', 'layout');
  return { ok: true };
}

export async function searchConversationsAction(query: string): Promise<ConversationSummary[]> {
  const { supabase, workspace } = await requireWorkspace();
  return searchConversations(supabase, workspace.id, String(query ?? ''));
}

/** Sets the model for a conversation's next replies, and remembers it as the person's default. */
export async function setConversationModelAction(id: string | null, selection: string): Promise<SimpleResult> {
  if (!selectionSchema.safeParse(selection).success) return { ok: false, message: 'That model isn’t available.' };
  const { supabase, profile } = await requireWorkspace();
  const catalog = await loadCatalog(supabase, profile);
  if (!selectionAvailable(catalog, selection)) {
    const name = findModel(catalog, selection)?.name;
    return { ok: false, message: name && selectionLocked(catalog, selection) ? lockedModelMessage(name) : 'That model isn’t available right now.' };
  }
  if (id) {
    const ctx = await ownConversation(id);
    if (!ctx) return { ok: false, message: 'That conversation wasn’t found.' };
    const { error } = await supabase.from('conversations').update({ model_selection: selection }).eq('id', id);
    if (error) return { ok: false, message: 'The model couldn’t be changed. Try again.' };
  }
  await supabase.from('profiles').update({ preferred_model: selection }).eq('id', profile.id);
  return { ok: true };
}
