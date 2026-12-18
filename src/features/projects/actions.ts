'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireWorkspace } from '@/server/auth/session';
import { fieldErrors, text, type ActionState } from '@/lib/validation';

const STATUSES = ['planned', 'active', 'on_hold', 'completed', 'archived'] as const;
const MODULES = ['general', 'intelligence', 'strategy', 'creative', 'campaigns', 'funnels', 'analytics', 'automations'] as const;

const projectSchema = z.object({
  name: z.string().trim().min(1, 'Name the project.').max(120, 'Use 120 characters or fewer.'),
  description: text(4000),
  status: z.enum(STATUSES),
  module: z.enum(MODULES),
  due_on: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use a valid date.')
    .nullable(),
});

const read = (fd: FormData) =>
  projectSchema.safeParse({
    name: fd.get('name') ?? '',
    description: fd.get('description') ?? '',
    status: fd.get('status') || 'planned',
    module: fd.get('module') || 'general',
    due_on: fd.get('due_on') ?? '',
  });

export async function createProjectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = read(fd);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: { name: String(fd.get('name') ?? '') } };
  const { supabase, workspace, profile } = await requireWorkspace();
  const { data, error } = await supabase.from('projects').insert({ ...parsed.data, workspace_id: workspace.id }).select('id').single();
  if (error || !data) return { message: 'The project couldn’t be created. Try again.' };
  await supabase.from('project_members').insert({ project_id: data.id, user_id: profile.id, role: 'lead' });
  revalidatePath('/app', 'layout');
  redirect(`/app/projects/${data.id}`);
}

export async function updateProjectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(fd.get('id'));
  const parsed = read(fd);
  if (!id.success) return { message: 'Project not found.' };
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { supabase, workspace } = await requireWorkspace();
  const { error, count } = await supabase.from('projects').update(parsed.data, { count: 'exact' }).eq('id', id.data).eq('workspace_id', workspace.id);
  if (error || count === 0) return { message: 'The project couldn’t be saved. Try again.' };
  revalidatePath('/app', 'layout');
  return { ok: true };
}

export async function deleteProjectAction(fd: FormData) {
  const id = z.uuid().safeParse(fd.get('id'));
  if (!id.success) return;
  const { supabase, workspace } = await requireWorkspace();
  const { data: files } = await supabase.from('assets').select('id, storage_path').eq('project_id', id.data).eq('workspace_id', workspace.id).eq('kind', 'project_file');
  const { error, count } = await supabase.from('projects').delete({ count: 'exact' }).eq('id', id.data).eq('workspace_id', workspace.id);
  if (error || count === 0) redirect(`/app/projects/${id.data}?error=delete`);
  if (files?.length) {
    await supabase.storage.from('workspace-files').remove(files.map((f) => f.storage_path));
    await supabase.from('assets').delete().in('id', files.map((f) => f.id));
  }
  revalidatePath('/app', 'layout');
  redirect('/app/projects?deleted=1');
}

export async function setProjectMemberAction(fd: FormData) {
  const projectId = z.uuid().safeParse(fd.get('projectId'));
  const userId = z.uuid().safeParse(fd.get('userId'));
  const op = fd.get('op');
  if (!projectId.success || !userId.success) return;
  const { supabase, workspace } = await requireWorkspace();
  const { data: project } = await supabase.from('projects').select('id').eq('id', projectId.data).eq('workspace_id', workspace.id).maybeSingle();
  if (!project) return;
  if (op === 'remove') await supabase.from('project_members').delete().eq('project_id', projectId.data).eq('user_id', userId.data);
  else await supabase.from('project_members').insert({ project_id: projectId.data, user_id: userId.data, role: 'contributor' });
  revalidatePath(`/app/projects/${projectId.data}`);
}
