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
  // Each section is written only if it has something in it, so an empty profile adds no hollow headings.
  const section = (title: string, fill: (out: string[]) => void) => {
    const out: string[] = [];
    fill(out);
    if (out.length) lines.push('', `## ${title}`, ...out);
  };
  const field = (out: string[], label: string, v: string | null | undefined) => {
    if (v && v.trim()) out.push(`${label}: ${v.trim()}`);
  };
  lines.push(`# Business context for workspace "${c.workspace.name}"`);
  section('Business', (out) => {
    const b = c.business;
    if (!b) return;
    field(out, 'Name', b.business_name);
    field(out, 'Website', b.website);
    field(out, 'Industry', b.industry);
    field(out, 'Type', b.business_type);
    field(out, 'Description', b.description);
    field(out, 'Value proposition', b.value_proposition);
    field(out, 'Differentiators', b.differentiators);
    field(out, 'Pricing', b.pricing_notes);
  });
  section('Products and services', (out) => {
    for (const o of c.offerings) {
      out.push(`- ${o.name} (${o.kind})${o.pricing ? ` — ${o.pricing}` : ''}${o.description ? `: ${o.description}` : ''}`);
    }
  });
  section('Audience', (out) => {
    for (const a of c.audiences) {
      out.push(`- ${a.name}${a.is_primary ? ' (primary)' : ''}`);
      for (const [k, v] of [['Who', a.description], ['Problems', a.problems], ['Motivations', a.motivations], ['Needs', a.needs], ['Objections', a.objections]] as const) {
        if (v && v.trim()) out.push(`  ${k}: ${v.trim()}`);
      }
    }
  });
  section('Brand', (out) => {
    const b = c.brand;
    if (!b) return;
    field(out, 'Voice', b.voice);
    field(out, 'Positioning', b.positioning);
    field(out, 'Tagline', b.tagline);
    field(out, 'Messaging guidelines', b.messaging_guidelines);
    if (b.colors.length) out.push(`Colours: ${b.colors.map((x) => `${x.name ? `${x.name} ` : ''}${x.hex}`).join(', ')}`);
  });
  section('Marketing', (out) => {
    const m = c.marketing;
    if (!m) return;
    if (m.objectives.length) out.push(`Objectives: ${m.objectives.map((o) => o.title).join('; ')}`);
    if (m.channels.length) out.push(`Channels: ${m.channels.join(', ')}`);
    field(out, 'Challenges', m.challenges);
    field(out, 'Current activities', m.current_activities);
    field(out, 'Growth priorities', m.growth_priorities);
  });
  section('Notes', (out) => {
    for (const n of c.knowledge.filter((k) => k.kind === 'note' && k.body).slice(0, 20)) out.push(`- ${n.title}: ${n.body!.slice(0, 800)}`);
  });
  return lines.join('\n');
}
