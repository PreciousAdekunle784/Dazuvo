/**
 * What the interface knows about AI in this deployment. Built on the server
 * from the model registry; never contains keys, endpoints or provider model IDs.
 */
export type ModelCategory = 'fast' | 'reasoning' | 'creative';
export type ModelCapabilities = { attachments: boolean; webSearch: boolean };

export type ModelOption = {
  id: string;
  name: string;
  description: string;
  intendedUse: string;
  category: ModelCategory;
  capabilities: ModelCapabilities;
  contextWindow: number | null;
  /** Enabled by an administrator AND reachable from this deployment. */
  available: boolean;
  /** Development-only test models, which are not AI. */
  isTest: boolean;
  /** Not included in the workspace's plan: shown, but can't be chosen. */
  locked: boolean;
};

export type VoicePrefs = { voiceName: string | null; speakReplies: boolean; dictationAutosend: boolean; voiceAutoEnd: boolean; brainDefault: boolean };

export type AiCatalog = {
  /** At least one model can answer. */
  connected: boolean;
  /** DAZUVO Auto is offered. */
  auto: boolean;
  /** Models administrators have switched on, including any that are currently unreachable. */
  models: ModelOption[];
  /** What a new conversation starts with: the person's preference if still valid, else the platform default. */
  initialSelection: string;
  voice: { dictation: boolean; voiceMode: boolean; voices: string[] };
  prefs: VoicePrefs;
  /** The workspace's plan, from the server. */
  plan: { name: string; tier: 'free' | 'paid' } | null;
  /** Capabilities the plan includes (feature keys). */
  features: string[];
};

export const AUTO = 'auto';

export const CATEGORY: Record<ModelCategory, { label: string; blurb: string }> = {
  fast: { label: 'Fast', blurb: 'Quick, everyday questions and edits' },
  reasoning: { label: 'Reasoning', blurb: 'Deeper analysis, strategy and complex questions' },
  creative: { label: 'Creative', blurb: 'Ideas, campaigns, copy and content' },
};

export const NOT_CONNECTED: AiCatalog = {
  connected: false,
  auto: false,
  models: [],
  initialSelection: AUTO,
  voice: { dictation: false, voiceMode: false, voices: [] },
  prefs: { voiceName: null, speakReplies: true, dictationAutosend: false, voiceAutoEnd: true, brainDefault: true },
  plan: null,
  features: [],
};

export function findModel(catalog: AiCatalog, selection: string): ModelOption | null {
  return selection === AUTO ? null : (catalog.models.find((m) => m.id === selection) ?? null);
}

/** Whether a selection can currently be used. */
export function selectionAvailable(catalog: AiCatalog, selection: string): boolean {
  if (selection === AUTO) return catalog.auto;
  const m = findModel(catalog, selection);
  return !!m && m.available && !m.locked;
}

/** A model the plan doesn't include. */
export function selectionLocked(catalog: AiCatalog, selection: string): boolean {
  return findModel(catalog, selection)?.locked ?? false;
}

/** What the composer may offer for a selection: what the model can do and the plan includes. Auto can route to any model the plan includes. */
export function capabilitiesFor(catalog: AiCatalog, selection: string): ModelCapabilities {
  const usable = (m: ModelOption | null | undefined): m is ModelOption => !!m && m.available && !m.locked;
  const pool = selection === AUTO ? catalog.models.filter(usable) : [findModel(catalog, selection)].filter(usable);
  return {
    attachments: catalog.features.includes('file_understanding') && pool.some((m) => m.capabilities.attachments),
    webSearch: catalog.features.includes('web_research') && pool.some((m) => m.capabilities.webSearch),
  };
}

/** A short name for a selection, e.g. "DAZUVO Auto" or a model's display name. */
export function selectionName(catalog: AiCatalog, selection: string): string {
  if (selection === AUTO) return 'DAZUVO Auto';
  return findModel(catalog, selection)?.name ?? 'Unavailable model';
}

/** Explains how a reply's model was chosen, from the `routing` recorded with it. */
export function routingLabel(routing: string | null): string | null {
  if (!routing) return null;
  if (routing === 'chosen') return null;
  const [kind, category, extra] = routing.split(':');
  if (kind === 'auto' && category && category in CATEGORY) {
    return `Auto · ${CATEGORY[category as ModelCategory].label}${extra === 'fallback' ? ' (fallback)' : ''}`;
  }
  if (kind === 'auto') return 'Auto';
  return null;
}

/** Why a model outside the workspace's plan can't be used. Shown on the dashboard and returned by the server. */
export function lockedModelMessage(name: string) {
  return `${name} is included in DAZUVO’s paid plans. Choose another model, or upgrade to use it.`;
}
