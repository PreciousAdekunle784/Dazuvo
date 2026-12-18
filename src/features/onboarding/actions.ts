'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireActiveUser, canManageWorkspace } from '@/server/auth/session';
import { currentWorkspace, parseTags, syncList } from '@/server/workspace';
import { fieldErrors, hexColor, text, url, workspaceNameSchema, type ActionState } from '@/lib/validation';

const step1 = z.object({
  fullName: z.string().trim().max(120, 'Use 120 characters or fewer.'),
  role: text(120),
  workspaceName: z.string().trim().max(80, 'Use 80 characters or fewer.'),
});
const step2 = z.object({
  business_name: text(120),
  website: url.nullable().optional(),
  industry: text(120),
  business_type: text(60),
  description: text(4000),
});
const step3 = z.object({ name: text(120), description: text(2000), problems: text(2000), motivations: text(2000) });
const step4 = z.object({ challenges: text(2000), growth_priorities: text(2000) });
const step5 = z.object({ voice: text(2000), positioning: text(2000), messaging_guidelines: text(4000) });

const val = (fd: FormData, k: string) => String(fd.get(k) ?? '');

export async function saveOnboardingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const step = Number(fd.get('step'));
  const intent = String(fd.get('intent') ?? 'autosave');
  if (![1, 2, 3, 4, 5].includes(step)) return { message: 'Unknown step.' };
  const session = await requireActiveUser('/onboarding');
  const { supabase, profile } = session;
  const autosave = intent === 'autosave';

  if (step === 1) {
    const parsed = step1.safeParse({ fullName: val(fd, 'fullName'), role: val(fd, 'role'), workspaceName: val(fd, 'workspaceName') });
    if (!parsed.success) return { errors: fieldErrors(parsed.error) };
    const { fullName, role, workspaceName } = parsed.data;
    if (!autosave && intent !== 'later') {
      const errors: Record<string, string> = {};
      if (!fullName) errors.fullName = 'Enter your name.';
      const wsName = workspaceNameSchema.safeParse(workspaceName);
      if (!wsName.success) errors.workspaceName = wsName.error.issues[0]!.message;
      if (Object.keys(errors).length) return { errors };
    }
    if (fullName) {
      const { error } = await supabase.from('profiles').update({ full_name: fullName, professional_role: role ?? null }).eq('id', profile.id);
      if (error) return { message: 'Your details couldn’t be saved. Try again.' };
    }
    const current = await currentWorkspace(session);
    if (!current && workspaceName && !autosave) {
      const { error } = await supabase.rpc('create_workspace', { p_name: workspaceName });
      if (error) {
        return { message: error.message.includes('workspace_limit') ? 'You’ve reached the limit of 5 workspaces you own.' : 'The workspace couldn’t be created. Try again.' };
      }
    } else if (current && workspaceName && canManageWorkspace(current.role) && workspaceName !== current.workspace.name) {
      await supabase.from('workspaces').update({ name: workspaceName }).eq('id', current.workspace.id);
    }
    if (intent === 'later' && !current && !workspaceName) redirect('/app');
  } else {
    const current = await currentWorkspace(session);
    if (!current) redirect('/onboarding?step=1');
    const ws = current.workspace.id;

    if (step === 2) {
      const parsed = step2.safeParse({
        business_name: val(fd, 'business_name'),
        website: val(fd, 'website'),
        industry: val(fd, 'industry'),
        business_type: val(fd, 'business_type'),
        description: val(fd, 'description'),
      });
      if (!parsed.success) return { errors: fieldErrors(parsed.error) };
      const { error } = await supabase.from('business_profiles').update(parsed.data).eq('workspace_id', ws);
      if (error) return { message: 'Your business details couldn’t be saved. Try again.' };
      const { data: existing } = await supabase.from('offerings').select('id, name, position').eq('workspace_id', ws);
      await syncList({
        existing: existing ?? [],
        submitted: parseTags(fd.getAll('offering')),
        labelKey: 'name',
        insert: (rows) => supabase.from('offerings').insert(rows.map((r) => ({ workspace_id: ws, name: r.label, position: r.position }))),
        update: (id, label, position) => supabase.from('offerings').update({ name: label, position }).eq('id', id),
        remove: (ids) => supabase.from('offerings').delete().in('id', ids),
      });
    }

    if (step === 3) {
      const parsed = step3.safeParse({
        name: val(fd, 'name'),
        description: val(fd, 'description'),
        problems: val(fd, 'problems'),
        motivations: val(fd, 'motivations'),
      });
      if (!parsed.success) return { errors: fieldErrors(parsed.error) };
      const d = parsed.data;
      const any = d.name || d.description || d.problems || d.motivations;
      const { data: primary } = await supabase.from('audience_segments').select('id').eq('workspace_id', ws).eq('is_primary', true).maybeSingle();
      const row = { name: d.name ?? 'Primary audience', description: d.description, problems: d.problems, motivations: d.motivations };
      const { error } = primary
        ? await supabase.from('audience_segments').update(row).eq('id', primary.id)
        : any
          ? await supabase.from('audience_segments').insert({ ...row, workspace_id: ws, is_primary: true })
          : { error: null };
      if (error) return { message: 'Your audience couldn’t be saved. Try again.' };
    }

    if (step === 4) {
      const parsed = step4.safeParse({ challenges: val(fd, 'challenges'), growth_priorities: val(fd, 'growth_priorities') });
      if (!parsed.success) return { errors: fieldErrors(parsed.error) };
      const channels = parseTags(fd.getAll('channel'), 30, 60).map((t) => t.label);
      const { error } = await supabase.from('marketing_profiles').update({ ...parsed.data, channels }).eq('workspace_id', ws);
      if (error) return { message: 'Your marketing details couldn’t be saved. Try again.' };
      const { data: existing } = await supabase.from('marketing_objectives').select('id, title, position').eq('workspace_id', ws);
      const submitted = parseTags(fd.getAll('objective'), 20, 160).map((t) => ({
        id: t.id ?? existing?.find((e) => e.title.toLowerCase() === t.label.toLowerCase())?.id,
        label: t.label,
      }));
      await syncList({
        existing: existing ?? [],
        submitted,
        labelKey: 'title',
        insert: (rows) => supabase.from('marketing_objectives').insert(rows.map((r) => ({ workspace_id: ws, title: r.label, position: r.position }))),
        update: (id, label, position) => supabase.from('marketing_objectives').update({ title: label, position }).eq('id', id),
        remove: (ids) => supabase.from('marketing_objectives').delete().in('id', ids),
      });
    }

    if (step === 5) {
      const parsed = step5.safeParse({ voice: val(fd, 'voice'), positioning: val(fd, 'positioning'), messaging_guidelines: val(fd, 'messaging_guidelines') });
      if (!parsed.success) return { errors: fieldErrors(parsed.error) };
      const colors: string[] = [];
      for (const c of fd.getAll('color').slice(0, 8)) {
        const r = hexColor.safeParse(String(c));
        if (r.success && !colors.includes(r.data)) colors.push(r.data);
        else if (!r.success && String(c).trim()) return { errors: { colors: r.error.issues[0]!.message } };
      }
      const { error } = await supabase.from('brand_profiles').update(parsed.data).eq('workspace_id', ws);
      if (error) return { message: 'Your brand details couldn’t be saved. Try again.' };
      const { data: existing } = await supabase.from('brand_colors').select('id, hex, position').eq('workspace_id', ws).order('position');
      const same = existing && existing.length === colors.length && existing.every((e, i) => e.hex === colors[i]);
      if (!same) {
        if (existing?.length) await supabase.from('brand_colors').delete().in('id', existing.map((e) => e.id));
        if (colors.length) await supabase.from('brand_colors').insert(colors.map((hex, position) => ({ workspace_id: ws, hex, position })));
      }
    }
  }

  const reached = intent === 'next' || intent === 'finish' ? Math.min(step + 1, 6) : step;
  if (reached > profile.onboarding_step) await supabase.from('profiles').update({ onboarding_step: reached }).eq('id', profile.id);

  if (intent === 'finish') {
    await supabase.from('profiles').update({ onboarding_completed_at: new Date().toISOString(), onboarding_step: 6 }).eq('id', profile.id);
    redirect('/app?welcome=1');
  }
  if (intent === 'next') redirect(`/onboarding?step=${step + 1}`);
  if (intent === 'back') redirect(`/onboarding?step=${Math.max(1, step - 1)}`);
  if (intent === 'later') redirect('/app');
  return { ok: true };
}
