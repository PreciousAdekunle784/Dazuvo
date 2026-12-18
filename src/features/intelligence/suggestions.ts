import type { SectionKey } from '@/lib/completeness';

/**
 * Starting points on the welcome screen. With AI connected, a start fills the
 * composer with a prompt (research starts switch to Research mode when the
 * provider can search). Without AI, it leads to a real workflow instead: the
 * Business Brain section it needs, or planning the work as a project.
 */
export type Start = {
  key: string;
  title: string;
  uses: SectionKey[];
  research: boolean;
  prompt: string;
  module: string;
};

export const STARTS: Start[] = [
  {
    key: 'market',
    title: 'Understand my market',
    uses: ['business', 'offerings'],
    research: true,
    module: 'strategy',
    prompt: 'Give me an overview of the market my business operates in: where demand is heading, what customers in it need most, and where my offerings fit. Be clear about what you’re unsure of.',
  },
  {
    key: 'competitors',
    title: 'Research my competitors',
    uses: ['business', 'offerings'],
    research: true,
    module: 'strategy',
    prompt: 'Research my main competitors. For each one, summarise their positioning, offer and public pricing, then show where I can stand apart. Cite your sources.',
  },
  {
    key: 'strategy',
    title: 'Develop a marketing strategy',
    uses: ['business', 'audience', 'marketing'],
    research: false,
    module: 'strategy',
    prompt: 'Draft a 90-day marketing strategy for my business from my objectives, audience and channels. Include priorities in order, what to do on each channel, and how I’ll know it’s working.',
  },
  {
    key: 'audience',
    title: 'Understand my target audience',
    uses: ['audience'],
    research: false,
    module: 'strategy',
    prompt: 'Help me understand my primary audience: their problems, motivations and objections, and the messages most likely to land with them. Point out gaps in what I’ve told you.',
  },
  {
    key: 'offer',
    title: 'Improve my offer',
    uses: ['offerings', 'audience'],
    research: false,
    module: 'strategy',
    prompt: 'Review my offerings and pricing against what my audience needs. Suggest specific improvements to the offer, how it’s packaged, and its value proposition.',
  },
  {
    key: 'campaign',
    title: 'Plan my next campaign',
    uses: ['marketing', 'audience', 'brand'],
    research: false,
    module: 'campaigns',
    prompt: 'Plan my next campaign: the objective, who it’s for, the core message, channels, a week-by-week timeline, and the assets I’ll need.',
  },
];

export const SECTION_LABEL: Record<SectionKey, string> = {
  business: 'Business',
  offerings: 'Offerings',
  audience: 'Audience',
  brand: 'Brand',
  marketing: 'Marketing',
};
