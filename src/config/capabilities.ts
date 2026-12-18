/**
 * Capability content and rollout status.
 *
 * STATUS IS A PLACEHOLDER — the real availability of each capability was not
 * provided. Update `status` here and the whole site (badges, legend) follows.
 *   'early-access'    → offered to early-access members first
 *   'in-development'  → being built now
 *   'roadmap'         → planned
 */
export type Status = 'early-access' | 'in-development' | 'roadmap';

export const statusLabel: Record<Status, string> = {
  'early-access': 'Early access',
  'in-development': 'In development',
  roadmap: 'On the roadmap',
};

export const statusHelp: Record<Status, string> = {
  'early-access': 'Rolling out first to early-access members.',
  'in-development': 'Being built now.',
  roadmap: 'Planned for a later release.',
};

export type CapabilityId =
  | 'research'
  | 'strategy'
  | 'creative'
  | 'video'
  | 'ads'
  | 'funnels'
  | 'automation'
  | 'analytics';

export type Capability = {
  id: CapabilityId;
  name: string;
  short: string;
  status: Status;
  lead: string;
  points: string[];
  feeds: string[];
};

export const capabilities: Capability[] = [
  {
    id: 'research',
    short: 'Research',
    name: 'Intelligence & Research',
    status: 'early-access',
    lead: 'Understand your market, competitors and customers without weeks of manual digging — and see where the openings are.',
    points: ['Market and competitor intelligence', 'Audience research and customer insights', 'Opportunities ranked by potential'],
    feeds: ['Strategy', 'Creative Studio'],
  },
  {
    id: 'strategy',
    short: 'Strategy',
    name: 'Marketing Strategy',
    status: 'early-access',
    lead: 'Turn research into positioning, offers and a campaign plan you can actually act on — with the reasoning shown.',
    points: ['Positioning and offer development', 'Campaign planning and channel mix', 'Growth plans with clear milestones'],
    feeds: ['Creative Studio', 'Advertising'],
  },
  {
    id: 'creative',
    short: 'Creative',
    name: 'Creative Studio',
    status: 'early-access',
    lead: 'Generate on-brand graphics, ad concepts, social content and copy from a single brief — then refine what works.',
    points: ['AI graphics and ad concepts', 'Social content and copywriting', 'Creative briefs and direction'],
    feeds: ['Advertising', 'Funnels'],
  },
  {
    id: 'video',
    short: 'Video & UGC',
    name: 'AI Video & UGC',
    status: 'roadmap',
    lead: 'Go from concept to script to video ad, including UGC-style creative, without a production schedule.',
    points: ['Video concepts and scripts', 'UGC-style creative generation', 'Product promotional videos'],
    feeds: ['Advertising', 'Creative Studio'],
  },
  {
    id: 'ads',
    short: 'Advertising',
    name: 'Advertising Intelligence',
    status: 'in-development',
    lead: 'Plan campaigns, choose the right creative and get clear guidance on where budget is working — you stay in control.',
    points: ['Advertising strategy and campaign structure', 'Creative recommendations per audience', 'Optimization guidance you approve'],
    feeds: ['Analytics', 'Funnels'],
  },
  {
    id: 'funnels',
    short: 'Funnels',
    name: 'Funnels & Conversion',
    status: 'in-development',
    lead: 'Build landing pages and journeys around your offer, then find the steps where people drop off.',
    points: ['Landing page creation', 'Funnel strategy and sales messaging', 'Conversion and journey optimization'],
    feeds: ['Analytics', 'Automation'],
  },
  {
    id: 'automation',
    short: 'Automation',
    name: 'Automation',
    status: 'roadmap',
    lead: 'Hand repetitive marketing work to workflows that run in the background — with your approval where it matters.',
    points: ['Marketing workflow automation', 'Triggered sequences and hand-offs', 'Approvals built into every flow'],
    feeds: ['Analytics', 'Creative Studio'],
  },
  {
    id: 'analytics',
    short: 'Analytics',
    name: 'Analytics & Insights',
    status: 'in-development',
    lead: 'See campaign performance in one place, with plain-language summaries and recommendations for what to do next.',
    points: ['Campaign performance analysis', 'Automated reporting', 'Data-driven recommendations'],
    feeds: ['Research', 'Strategy'],
  },
];
