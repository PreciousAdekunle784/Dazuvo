/**
 * Business Brain completeness. Deterministic checks over stored fields; it
 * measures how much context exists, not how good it is.
 */
export type BrainSnapshot = {
  business: {
    business_name: string | null;
    website: string | null;
    industry: string | null;
    business_type: string | null;
    description: string | null;
    value_proposition: string | null;
    differentiators: string | null;
    pricing_notes: string | null;
  } | null;
  offerings: { description: string | null; pricing: string | null; value_proposition: string | null }[];
  audiences: { is_primary: boolean; description: string | null; problems: string | null; motivations: string | null; needs: string | null; objections: string | null }[];
  brand: { voice: string | null; positioning: string | null; messaging_guidelines: string | null } | null;
  colorCount: number;
  logoCount: number;
  marketing: { channels: string[]; challenges: string | null; current_activities: string | null; growth_priorities: string | null } | null;
  objectiveCount: number;
  knowledgeCount: number;
};

export type SectionKey = 'business' | 'offerings' | 'audience' | 'brand' | 'marketing';

export type Check = { label: string; done: boolean };
export type SectionScore = { key: SectionKey; title: string; done: number; total: number; checks: Check[] };

const has = (v: string | null | undefined) => Boolean(v && v.trim());

export function scoreBrain(s: BrainSnapshot): { sections: SectionScore[]; percent: number } {
  const b = s.business;
  const primary = s.audiences.find((a) => a.is_primary) ?? s.audiences[0];
  const sections: Omit<SectionScore, 'done' | 'total'>[] = [
    {
      key: 'business',
      title: 'Business',
      checks: [
        { label: 'Business name', done: has(b?.business_name) },
        { label: 'Website', done: has(b?.website) },
        { label: 'Industry', done: has(b?.industry) },
        { label: 'Business type', done: has(b?.business_type) },
        { label: 'Description', done: has(b?.description) },
      ],
    },
    {
      key: 'offerings',
      title: 'Products & services',
      checks: [
        { label: 'At least one product or service', done: s.offerings.length > 0 },
        { label: 'Descriptions for your offerings', done: s.offerings.some((o) => has(o.description)) },
        { label: 'Value proposition', done: has(b?.value_proposition) || s.offerings.some((o) => has(o.value_proposition)) },
        { label: 'Differentiators', done: has(b?.differentiators) },
        { label: 'Pricing', done: has(b?.pricing_notes) || s.offerings.some((o) => has(o.pricing)) },
      ],
    },
    {
      key: 'audience',
      title: 'Audience',
      checks: [
        { label: 'A target audience', done: Boolean(primary) },
        { label: 'Who they are', done: has(primary?.description) },
        { label: 'Problems they face', done: has(primary?.problems) },
        { label: 'Needs and motivations', done: has(primary?.motivations) || has(primary?.needs) },
        { label: 'Objections', done: has(primary?.objections) },
      ],
    },
    {
      key: 'brand',
      title: 'Brand',
      checks: [
        { label: 'Brand voice', done: has(s.brand?.voice) },
        { label: 'Positioning', done: has(s.brand?.positioning) },
        { label: 'Messaging guidelines', done: has(s.brand?.messaging_guidelines) },
        { label: 'Brand colours', done: s.colorCount > 0 },
        { label: 'Logo uploaded', done: s.logoCount > 0 },
      ],
    },
    {
      key: 'marketing',
      title: 'Marketing',
      checks: [
        { label: 'Objectives', done: s.objectiveCount > 0 },
        { label: 'Channels', done: (s.marketing?.channels.length ?? 0) > 0 },
        { label: 'Challenges', done: has(s.marketing?.challenges) },
        { label: 'Growth priorities', done: has(s.marketing?.growth_priorities) },
        { label: 'Current activities', done: has(s.marketing?.current_activities) },
      ],
    },
  ];
  const scored = sections.map((x) => ({ ...x, done: x.checks.filter((c) => c.done).length, total: x.checks.length }));
  const done = scored.reduce((n, x) => n + x.done, 0);
  const total = scored.reduce((n, x) => n + x.total, 0);
  return { sections: scored, percent: Math.round((done / total) * 100) };
}

export const INDUSTRIES = [
  'Agency & consulting',
  'B2B software',
  'Consumer apps',
  'E-commerce & retail',
  'Education',
  'Finance',
  'Food & hospitality',
  'Health & wellness',
  'Media & entertainment',
  'Professional services',
  'Real estate',
  'Travel',
  'Non-profit',
  'Other',
];

export const BUSINESS_TYPES = ['B2B', 'B2C', 'B2B and B2C', 'Marketplace', 'Non-profit', 'Other'];

export const CHANNELS = [
  'Website & SEO',
  'Paid search',
  'Paid social',
  'Organic social',
  'Email',
  'Content & blog',
  'Video',
  'Partnerships',
  'Events',
  'Community',
  'PR',
  'Outbound sales',
  'Marketplaces',
  'Referrals',
];

export const OBJECTIVES = [
  'Grow brand awareness',
  'Generate more leads',
  'Increase sales or conversions',
  'Launch a new product',
  'Improve customer retention',
  'Enter a new market',
  'Lower acquisition costs',
  'Build a content engine',
];

export const ROLES = ['Founder or owner', 'Head of marketing', 'Marketing manager', 'Marketer', 'Agency', 'Freelancer', 'Growth or performance', 'Other'];
