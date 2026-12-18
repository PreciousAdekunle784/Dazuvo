import 'server-only';
import type { BusinessContext } from '@/server/context/businessContext';
import type { SectionKey } from '@/lib/completeness';

/** What the composer's context line and the context panel show. Stored facts only. */
export type ContextSummary = {
  businessName: string | null;
  sections: { key: SectionKey; label: string; filled: boolean; done: number; total: number }[];
  offerings: string[];
  primaryAudience: string | null;
  voice: string | null;
  objectives: string[];
  knowledgeCount: number;
  percent: number;
};

const LABEL: Record<SectionKey, string> = {
  business: 'Business',
  offerings: 'Offerings',
  audience: 'Audience',
  brand: 'Brand',
  marketing: 'Marketing',
};

export function summariseContext(c: BusinessContext): ContextSummary {
  const primary = c.audiences.find((a) => a.is_primary) ?? c.audiences[0];
  return {
    businessName: c.business?.business_name?.trim() || null,
    sections: c.completeness.sections.map((s) => ({ key: s.key, label: LABEL[s.key], filled: s.done > 0, done: s.done, total: s.total })),
    offerings: c.offerings.map((o) => o.name).filter(Boolean).slice(0, 6),
    primaryAudience: primary?.name?.trim() || null,
    voice: c.brand?.voice?.trim() || null,
    objectives: (c.marketing?.objectives ?? []).map((o) => o.title).filter(Boolean).slice(0, 4),
    knowledgeCount: c.knowledge.length,
    percent: c.completeness.percent,
  };
}
