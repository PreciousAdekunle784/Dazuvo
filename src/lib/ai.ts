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
};

export type VoicePrefs = { voiceName: string | null; speakReplies: boolean; dictationAutosend: boolean; voiceAutoEnd: boolean };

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
  prefs: { voiceName: null, speakReplies: true, dictationAutosend: false, voiceAutoEnd: true },
};

export function findModel(catalog: AiCatalog, selection: string): ModelOption | null {
  return selection === AUTO ? null : (catalog.models.find((m) => m.id === selection) ?? null);
}

/** Whether a selection can currently be used. */
export function selectionAvailable(catalog: AiCatalog, selection: string): boolean {
  if (selection === AUTO) return catalog.auto;
  return findModel(catalog, selection)?.available ?? false;
}

/** What the composer may offer for a selection. Auto can route to any available model. */
export function capabilitiesFor(catalog: AiCatalog, selection: string): ModelCapabilities {
  const pool = selection === AUTO ? catalog.models.filter((m) => m.available) : [findModel(catalog, selection)].filter((m): m is ModelOption => !!m?.available);
  return { attachments: pool.some((m) => m.capabilities.attachments), webSearch: pool.some((m) => m.capabilities.webSearch) };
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
