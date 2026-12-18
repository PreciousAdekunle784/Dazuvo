/**
 * Workspace navigation and module availability. "available" modules work in
 * Phase One; "planned" modules have a foundation page and are clearly marked.
 */
export type ModuleStatus = 'available' | 'planned';

export type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: string;
  status: ModuleStatus;
  summary?: string;
};

export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Workspace',
    items: [
      { key: 'overview', label: 'Overview', href: '/app', icon: 'overview', status: 'available' },
      { key: 'brain', label: 'Business Brain', href: '/app/brain', icon: 'brain', status: 'available' },
      { key: 'intelligence', label: 'Intelligence', href: '/app/intelligence', icon: 'intelligence', status: 'planned' },
      { key: 'strategy', label: 'Strategy', href: '/app/strategy', icon: 'strategy', status: 'planned' },
      { key: 'creative', label: 'Creative Studio', href: '/app/creative', icon: 'creative', status: 'planned' },
      { key: 'campaigns', label: 'Campaigns', href: '/app/campaigns', icon: 'campaigns', status: 'planned' },
    ],
  },
  {
    group: 'Growth',
    items: [
      { key: 'funnels', label: 'Funnels & Conversion', href: '/app/funnels', icon: 'funnels', status: 'planned' },
      { key: 'analytics', label: 'Analytics', href: '/app/analytics', icon: 'analytics', status: 'planned' },
      { key: 'automations', label: 'Automations', href: '/app/automations', icon: 'automations', status: 'planned' },
    ],
  },
  {
    group: 'Management',
    items: [
      { key: 'projects', label: 'Projects', href: '/app/projects', icon: 'projects', status: 'available' },
      { key: 'assets', label: 'Assets', href: '/app/assets', icon: 'assets', status: 'available' },
      { key: 'team', label: 'Team', href: '/app/team', icon: 'team', status: 'available' },
      { key: 'settings', label: 'Settings', href: '/app/settings', icon: 'settings', status: 'available' },
    ],
  },
];

export type BrainInput = 'business' | 'offerings' | 'audience' | 'brand' | 'marketing';

export type ModuleSpec = {
  key: string;
  label: string;
  purpose: string;
  willDo: string[];
  uses: BrainInput[];
  todayYouCan: string;
};

/** What each planned module is for, and which Business Brain sections it will read. */
export const MODULES: Record<string, ModuleSpec> = {
  intelligence: {
    key: 'intelligence',
    label: 'Intelligence',
    purpose: 'Market, competitor and audience research grounded in your business context.',
    willDo: ['Research markets and competitors you name', 'Summarise audience signals and trends', 'Turn findings into notes in your Business Brain'],
    uses: ['business', 'offerings', 'audience'],
    todayYouCan: 'Record what you already know about your market and competitors as notes in the Business Brain.',
  },
  strategy: {
    key: 'strategy',
    label: 'Strategy',
    purpose: 'Marketing plans built from your objectives, audience and positioning.',
    willDo: ['Draft channel and messaging strategies', 'Connect objectives to measurable plans', 'Keep plans in step with your Business Brain'],
    uses: ['audience', 'brand', 'marketing'],
    todayYouCan: 'Set objectives, channels and priorities in the Business Brain, and plan work as projects.',
  },
  creative: {
    key: 'creative',
    label: 'Creative Studio',
    purpose: 'On-brand copy and creative concepts that follow your voice and guidelines.',
    willDo: ['Draft copy in your brand voice', 'Develop creative concepts for campaigns', 'Check work against your messaging guidelines'],
    uses: ['brand', 'offerings', 'audience'],
    todayYouCan: 'Store your voice, positioning, colours, logos and guidelines so creative work starts from them.',
  },
  campaigns: {
    key: 'campaigns',
    label: 'Campaigns',
    purpose: 'Plan, launch and track campaigns across channels in one place.',
    willDo: ['Plan campaigns from strategy', 'Coordinate assets and timelines', 'Track status across channels'],
    uses: ['marketing', 'audience', 'brand'],
    todayYouCan: 'Plan campaign work as projects with files, owners and due dates.',
  },
  funnels: {
    key: 'funnels',
    label: 'Funnels & Conversion',
    purpose: 'Map and improve the journey from first touch to conversion.',
    willDo: ['Map funnel stages for each audience', 'Identify drop-off points', 'Suggest conversion experiments'],
    uses: ['audience', 'offerings', 'marketing'],
    todayYouCan: 'Describe your audience’s problems, needs and objections in the Business Brain.',
  },
  analytics: {
    key: 'analytics',
    label: 'Analytics',
    purpose: 'Performance reporting from your connected marketing data.',
    willDo: ['Connect data sources', 'Report against your objectives', 'Explain what changed and why'],
    uses: ['marketing'],
    todayYouCan: 'Define the objectives that reporting will measure against. No data sources are connected yet.',
  },
  automations: {
    key: 'automations',
    label: 'Automations',
    purpose: 'Recurring marketing work handled on a schedule or trigger.',
    willDo: ['Run recurring tasks on a schedule', 'React to events from connected tools', 'Keep a log of everything automated'],
    uses: ['marketing', 'brand'],
    todayYouCan: 'Note recurring activities under current activities in the Business Brain.',
  },
};

export const BRAIN_SECTION_HREF: Record<BrainInput, string> = {
  business: '/app/brain?tab=business',
  offerings: '/app/brain?tab=offerings',
  audience: '/app/brain?tab=audience',
  brand: '/app/brain?tab=brand',
  marketing: '/app/brain?tab=marketing',
};
