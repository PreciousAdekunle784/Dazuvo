import 'server-only';
import { aiProviderName } from '@/server/env';
import { createTestProvider } from './testProvider';

/**
 * AI provider abstraction.
 *
 * No real model is connected in this build. Conversations, streaming, stop,
 * retry, attachments and research sources are all built against this
 * contract. To connect a model, implement AiProvider in an adapter (for
 * example `anthropic.ts` or `gemini.ts`), register it below, and set
 * AI_PROVIDER plus that provider's API key on the server.
 *
 * Capabilities decide what the interface offers: the composer shows "Attach"
 * only when `attachments` is true, and "Research" only when `webSearch` is true.
 */
import { AiProviderError, type AiCapabilities, type AiProvider } from './types';

export * from './types';

const notConfigured: AiProvider = {
  id: 'none',
  label: 'Not connected',
  model: '',
  configured: false,
  capabilities: { attachments: false, webSearch: false },
  // eslint-disable-next-line require-yield
  async *stream() {
    throw new AiProviderError('No AI provider is connected to this deployment yet.');
  },
};

/**
 * The test provider exists so the conversation system can be tested end to
 * end without a model. It is refused in production builds and requires an
 * explicit opt-in, and it labels everything it writes as a test.
 */
function testProviderAllowed() {
  return process.env.NODE_ENV !== 'production' && process.env.DAZUVO_TEST_AI === 'true';
}

const registry: Record<string, () => AiProvider | null> = {
  test: () => (testProviderAllowed() ? createTestProvider() : null),
  // anthropic: () => createAnthropicProvider(process.env.ANTHROPIC_API_KEY),
  // gemini: () => createGeminiProvider(process.env.GEMINI_API_KEY),
};

export function getAiProvider(): AiProvider {
  const name = aiProviderName();
  if (!name) return notConfigured;
  const provider = registry[name]?.() ?? null;
  if (!provider) {
    console.error(`[ai] AI_PROVIDER "${name}" is not available in this deployment.`);
    return notConfigured;
  }
  return provider;
}

/** What the interface needs to know. Never includes keys or internal settings. */
export type AiStatus = { connected: boolean; label: string; capabilities: AiCapabilities; isTest: boolean };

export function aiStatus(): AiStatus {
  const p = getAiProvider();
  return { connected: p.configured, label: p.label, capabilities: p.capabilities, isTest: p.id === 'test' };
}
