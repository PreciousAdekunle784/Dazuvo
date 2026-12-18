import 'server-only';
import type { ServerClient } from '@/server/supabase/server';
import { scoreBrain, type BrainSnapshot, type SectionScore } from '@/lib/completeness';
import type { Tables } from '@/lib/database.types';

/**
 * Centralised business context for a workspace. This is the contract later AI
 * modules consume: structured fields, not inferences. Queries run through the
 * caller's RLS-bound client, so a non-member gets nothing.
 */
export type BusinessContext = {
  workspace: { id: string; name: string };
  business: Tables<'business_profiles'> | null;
  offerings: Tables<'offerings'>[];
  audiences: Tables<'audience_segments'>[];
  brand: (Tables<'brand_profiles'> & { colors: Tables<'brand_colors'>[] }) | null;
  marketing: (Tables<'marketing_profiles'> & { objectives: Tables<'marketing_objectives'>[] }) | null;
  knowledge: Pick<Tables<'knowledge_items'>, 'id' | 'kind' | 'category' | 'title' | 'body' | 'url' | 'updated_at'>[];
  assets: Pick<Tables<'assets'>, 'id' | 'kind' | 'file_name' | 'mime_type'>[];
  completeness: { percent: number; sections: SectionScore[] };
};

export class WorkspaceNotFound extends Error {}

export async function getBusinessContext(supabase: ServerClient, workspaceId: string): Promise<BusinessContext> {
  const [ws, business, offerings, audiences, brand, colors, marketing, objectives, knowledge, assets] = await Promise.all([
    supabase.from('workspaces').select('id, name').eq('id', workspaceId).maybeSingle(),
    supabase.from('business_profiles').select('*').eq('workspace_id', workspaceId).maybeSingle(),
    supabase.from('offerings').select('*').eq('workspace_id', workspaceId).order('position').order('created_at'),
    supabase.from('audience_segments').select('*').eq('workspace_id', workspaceId).order('is_primary', { ascending: false }).order('position').order('created_at'),
    supabase.from('brand_profiles').select('*').eq('workspace_id', workspaceId).maybeSingle(),
    supabase.from('brand_colors').select('*').eq('workspace_id', workspaceId).order('position'),
    supabase.from('marketing_profiles').select('*').eq('workspace_id', workspaceId).maybeSingle(),
    supabase.from('marketing_objectives').select('*').eq('workspace_id', workspaceId).order('position').order('created_at'),
    supabase.from('knowledge_items').select('id, kind, category, title, body, url, updated_at').eq('workspace_id', workspaceId).order('updated_at', { ascending: false }).limit(200),
    supabase.from('assets').select('id, kind, file_name, mime_type').eq('workspace_id', workspaceId).eq('status', 'ready').in('kind', ['brand_logo', 'brand_guideline', 'document', 'reference']),
  ]);
  if (!ws.data) throw new WorkspaceNotFound();

  const snapshot: BrainSnapshot = {
    business: business.data,
    offerings: offerings.data ?? [],
    audiences: audiences.data ?? [],
    brand: brand.data,
    colorCount: colors.data?.length ?? 0,
    logoCount: (assets.data ?? []).filter((a) => a.kind === 'brand_logo').length,
    marketing: marketing.data,
    objectiveCount: objectives.data?.length ?? 0,
    knowledgeCount: knowledge.data?.length ?? 0,
  };

  return {
    workspace: ws.data,
    business: business.data,
    offerings: offerings.data ?? [],
    audiences: audiences.data ?? [],
    brand: brand.data ? { ...brand.data, colors: colors.data ?? [] } : null,
    marketing: marketing.data ? { ...marketing.data, objectives: objectives.data ?? [] } : null,
    knowledge: knowledge.data ?? [],
    assets: assets.data ?? [],
    completeness: scoreBrain(snapshot),
  };
}

/**
 * Plain-text rendering of the context for a language-model prompt. Deterministic
 * and limited to stored facts; empty fields are omitted rather than invented.
 */
export function formatContextForPrompt(c: BusinessContext): string {
  const lines: string[] = [];
  const add = (label: string, v: string | null | undefined) => {
    if (v && v.trim()) lines.push(`${label}: ${v.trim()}`);
  };
  lines.push(`# Business context for workspace "${c.workspace.name}"`);
  if (c.business) {
    lines.push('', '## Business');
    add('Name', c.business.business_name);
    add('Website', c.business.website);
    add('Industry', c.business.industry);
    add('Type', c.business.business_type);
    add('Description', c.business.description);
    add('Value proposition', c.business.value_proposition);
    add('Differentiators', c.business.differentiators);
    add('Pricing', c.business.pricing_notes);
  }
  if (c.offerings.length) {
    lines.push('', '## Products and services');
    for (const o of c.offerings) {
      lines.push(`- ${o.name} (${o.kind})${o.pricing ? ` — ${o.pricing}` : ''}${o.description ? `: ${o.description}` : ''}`);
    }
  }
  if (c.audiences.length) {
    lines.push('', '## Audience');
    for (const a of c.audiences) {
      lines.push(`- ${a.name}${a.is_primary ? ' (primary)' : ''}`);
      for (const [k, v] of [['Who', a.description], ['Problems', a.problems], ['Motivations', a.motivations], ['Needs', a.needs], ['Objections', a.objections]] as const) {
        if (v && v.trim()) lines.push(`  ${k}: ${v.trim()}`);
      }
    }
  }
  if (c.brand) {
    lines.push('', '## Brand');
    add('Voice', c.brand.voice);
    add('Positioning', c.brand.positioning);
    add('Tagline', c.brand.tagline);
    add('Messaging guidelines', c.brand.messaging_guidelines);
    if (c.brand.colors.length) lines.push(`Colours: ${c.brand.colors.map((x) => `${x.name ? `${x.name} ` : ''}${x.hex}`).join(', ')}`);
  }
  if (c.marketing) {
    lines.push('', '## Marketing');
    if (c.marketing.objectives.length) lines.push(`Objectives: ${c.marketing.objectives.map((o) => o.title).join('; ')}`);
    if (c.marketing.channels.length) lines.push(`Channels: ${c.marketing.channels.join(', ')}`);
    add('Challenges', c.marketing.challenges);
    add('Current activities', c.marketing.current_activities);
    add('Growth priorities', c.marketing.growth_priorities);
  }
  const notes = c.knowledge.filter((k) => k.kind === 'note' && k.body);
  if (notes.length) {
    lines.push('', '## Notes');
    for (const n of notes.slice(0, 20)) lines.push(`- ${n.title}: ${n.body!.slice(0, 800)}`);
  }
  return lines.join('\n');
}
