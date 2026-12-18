import 'server-only';
import { aiProviderName } from '@/server/env';

/**
 * AI provider abstraction. Phase One ships the contract and an explicit
 * "not configured" provider; no model is called anywhere. Add an adapter by
 * implementing AiProvider and registering it below, then set AI_PROVIDER.
 */
export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type AiResult = { ok: true; text: string } | { ok: false; reason: 'not_configured' | 'provider_error'; message: string };

export interface AiProvider {
  readonly id: string;
  readonly configured: boolean;
  generate(input: { messages: AiMessage[]; maxTokens?: number }): Promise<AiResult>;
}

const notConfigured: AiProvider = {
  id: 'none',
  configured: false,
  async generate() {
    return { ok: false, reason: 'not_configured', message: 'No AI provider is connected to this deployment yet.' };
  },
};

const registry: Record<string, () => AiProvider> = {
  // e.g. anthropic: () => createAnthropicProvider(process.env.ANTHROPIC_API_KEY!)
};

export function getAiProvider(): AiProvider {
  const name = aiProviderName();
  if (!name) return notConfigured;
  const factory = registry[name];
  if (!factory) {
    console.error(`[ai] AI_PROVIDER "${name}" has no registered adapter.`);
    return notConfigured;
  }
  return factory();
}
