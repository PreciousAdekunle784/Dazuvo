'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireWorkspace } from '@/server/auth/session';
import { parseTags } from '@/server/workspace';
import { fieldErrors, hexColor, text, url, type ActionState } from '@/lib/validation';

const v = (fd: FormData, k: string) => String(fd.get(k) ?? '');
const done = (): ActionState => {
  revalidatePath('/app', 'layout');
  return { ok: true };
};
const failed = (what: string): ActionState => ({ message: `${what} couldn’t be saved. Try again.` });

const businessSchema = z.object({
  business_name: text(120),
  website: url.nullable().optional(),
  industry: text(120),
  business_type: text(60),
  description: text(4000),
  value_proposition: text(2000),
  differentiators: text(2000),
  pricing_notes: text(2000),
});

export async function saveBusinessAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = businessSchema.safeParse(Object.fromEntries(Object.keys(businessSchema.shape).map((k) => [k, v(fd, k)])));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from('business_profiles').update(parsed.data).eq('workspace_id', workspace.id);
  return error ? failed('Business details') : done();
}

const brandSchema = z.object({ voice: text(2000), positioning: text(2000), tagline: text(200), messaging_guidelines: text(4000) });

export async function saveBrandAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = brandSchema.safeParse({ voice: v(fd, 'voice'), positioning: v(fd, 'positioning'), tagline: v(fd, 'tagline'), messaging_guidelines: v(fd, 'messaging_guidelines') });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const colors: { hex: string; name: string | null }[] = [];
  const names = fd.getAll('color_name');
  for (const [i, c] of fd.getAll('color').slice(0, 8).entries()) {
    const r = hexColor.safeParse(String(c));
    if (!r.success) {
      if (String(c).trim()) return { errors: { colors: r.error.issues[0]!.message } };
      continue;
    }
    if (!colors.some((x) => x.hex === r.data)) colors.push({ hex: r.data, name: String(names[i] ?? '').trim().slice(0, 60) || null });
  }
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const { error } = await supabase.from('brand_profiles').update(parsed.data).eq('workspace_id', ws);
  if (error) return failed('Brand details');
  const { data: existing } = await supabase.from('brand_colors').select('id, hex, name').eq('workspace_id', ws).order('position');
  const same = existing && existing.length === colors.length && existing.every((e, i) => e.hex === colors[i]!.hex && (e.name ?? null) === colors[i]!.name);
  if (!same) {
    if (existing?.length) await supabase.from('brand_colors').delete().in('id', existing.map((e) => e.id));
    if (colors.length) await supabase.from('brand_colors').insert(colors.map((c, position) => ({ workspace_id: ws, ...c, position })));
  }
  return done();
}

const marketingSchema = z.object({ challenges: text(2000), current_activities: text(2000), growth_priorities: text(2000) });

export async function saveMarketingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = marketingSchema.safeParse({ challenges: v(fd, 'challenges'), current_activities: v(fd, 'current_activities'), growth_priorities: v(fd, 'growth_priorities') });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const channels = parseTags(fd.getAll('channel'), 30, 60).map((t) => t.label);
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase.from('marketing_profiles').update({ ...parsed.data, channels }).eq('workspace_id', workspace.id);
  return error ? failed('Marketing details') : done();
}

// ───────────── Offerings ─────────────
const offeringSchema = z.object({
  name: z.string().trim().min(1, 'Give it a name.').max(120),
  kind: z.enum(['product', 'service']),
  description: text(2000),
  pricing: text(300),
  value_proposition: text(1000),
});
const idSchema = z.uuid();

export async function saveOfferingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = offeringSchema.safeParse({ name: v(fd, 'name'), kind: v(fd, 'kind') || 'product', description: v(fd, 'description'), pricing: v(fd, 'pricing'), value_proposition: v(fd, 'value_proposition') });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { supabase, workspace } = await requireWorkspace();
  const id = idSchema.safeParse(fd.get('id'));
  const { error } = id.success
    ? await supabase.from('offerings').update(parsed.data).eq('id', id.data).eq('workspace_id', workspace.id)
    : await supabase.from('offerings').insert({ ...parsed.data, workspace_id: workspace.id, position: 999 });
  if (error) return failed('The product or service');
  if (!id.success) {
    revalidatePath('/app', 'layout');
    return { ok: true, message: 'added' };
  }
  return done();
}

// ───────────── Audiences ─────────────
const audienceSchema = z.object({
  name: z.string().trim().min(1, 'Name this audience.').max(120),
  description: text(2000),
  problems: text(2000),
  motivations: text(2000),
  needs: text(2000),
  objections: text(2000),
});

export async function saveAudienceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = audienceSchema.safeParse(Object.fromEntries(Object.keys(audienceSchema.shape).map((k) => [k, v(fd, k)])));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { supabase, workspace } = await requireWorkspace();
  const id = idSchema.safeParse(fd.get('id'));
  if (id.success) {
    const { error } = await supabase.from('audience_segments').update(parsed.data).eq('id', id.data).eq('workspace_id', workspace.id);
    return error ? failed('The audience') : done();
  }
  const { count } = await supabase.from('audience_segments').select('id', { count: 'exact', head: true }).eq('workspace_id', workspace.id);
  const { error } = await supabase.from('audience_segments').insert({ ...parsed.data, workspace_id: workspace.id, is_primary: (count ?? 0) === 0, position: count ?? 0 });
  if (error) return failed('The audience');
  revalidatePath('/app', 'layout');
  return { ok: true, message: 'added' };
}

export async function makePrimaryAudienceAction(fd: FormData) {
  const id = idSchema.safeParse(fd.get('id'));
  if (!id.success) return;
  const { supabase, workspace } = await requireWorkspace();
  await supabase.from('audience_segments').update({ is_primary: false }).eq('workspace_id', workspace.id).eq('is_primary', true);
  await supabase.from('audience_segments').update({ is_primary: true }).eq('id', id.data).eq('workspace_id', workspace.id);
  revalidatePath('/app', 'layout');
}

// ───────────── Objectives ─────────────
const objectiveSchema = z.object({ title: z.string().trim().min(1, 'Describe the objective.').max(160), detail: text(1000), status: z.enum(['active', 'achieved', 'paused']) });

export async function saveObjectiveAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = objectiveSchema.safeParse({ title: v(fd, 'title'), detail: v(fd, 'detail'), status: v(fd, 'status') || 'active' });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { supabase, workspace } = await requireWorkspace();
  const id = idSchema.safeParse(fd.get('id'));
  const { error } = id.success
    ? await supabase.from('marketing_objectives').update(parsed.data).eq('id', id.data).eq('workspace_id', workspace.id)
    : await supabase.from('marketing_objectives').insert({ ...parsed.data, workspace_id: workspace.id, position: 999 });
  if (error) return failed('The objective');
  revalidatePath('/app', 'layout');
  return { ok: true, message: id.success ? undefined : 'added' };
}

// ───────────── Knowledge ─────────────
const CATEGORIES = ['general', 'business', 'offerings', 'audience', 'brand', 'marketing'] as const;
const noteSchema = z.object({
  kind: z.enum(['note', 'link']),
  title: z.string().trim().min(1, 'Add a title.').max(160),
  body: text(20000),
  url: url.nullable().optional(),
  category: z.enum(CATEGORIES),
});

export async function saveKnowledgeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = noteSchema.safeParse({ kind: v(fd, 'kind') || 'note', title: v(fd, 'title'), body: v(fd, 'body'), url: v(fd, 'url'), category: v(fd, 'category') || 'general' });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  if (parsed.data.kind === 'link' && !parsed.data.url) return { errors: { url: 'Add the web address.' } };
  const { supabase, workspace } = await requireWorkspace();
  const id = idSchema.safeParse(fd.get('id'));
  if (id.success) {
    const { kind: _k, ...rest } = parsed.data;
    const { error } = await supabase.from('knowledge_items').update(rest).eq('id', id.data).eq('workspace_id', workspace.id).neq('kind', 'document');
    return error ? failed('The item') : done();
  }
  const { error } = await supabase.from('knowledge_items').insert({ ...parsed.data, workspace_id: workspace.id });
  if (error) return failed('The item');
  revalidatePath('/app', 'layout');
  return { ok: true, message: 'added' };
}

const TABLES = { offering: 'offerings', audience: 'audience_segments', objective: 'marketing_objectives', knowledge: 'knowledge_items' } as const;

/** Deletes a Business Brain list item in the current workspace. */
export async function deleteBrainItemAction(fd: FormData) {
  const type = String(fd.get('type')) as keyof typeof TABLES;
  const id = idSchema.safeParse(fd.get('id'));
  if (!(type in TABLES) || !id.success) return;
  const { supabase, workspace } = await requireWorkspace();
  if (type === 'knowledge') {
    const { data: item } = await supabase.from('knowledge_items').select('asset_id, kind').eq('id', id.data).eq('workspace_id', workspace.id).maybeSingle();
    if (item?.kind === 'document' && item.asset_id) {
      const { data: asset } = await supabase.from('assets').select('storage_path').eq('id', item.asset_id).maybeSingle();
      if (asset) await supabase.storage.from('workspace-files').remove([asset.storage_path]);
      await supabase.from('assets').delete().eq('id', item.asset_id);
    }
  }
  await supabase.from(TABLES[type]).delete().eq('id', id.data).eq('workspace_id', workspace.id);
  revalidatePath('/app', 'layout');
}
