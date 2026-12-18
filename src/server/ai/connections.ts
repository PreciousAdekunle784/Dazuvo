import 'server-only';
import { modelServerConfig } from '@/server/env';
import { compatibleConnection } from './adapters/compatible';
import { createTestChat } from './testProvider';
import type { AiConnection } from './types';

/**
 * The provider connections this deployment can use. A model in the registry
 * names one of these; it is offered only when its connection is configured.
 *
 *   dazuvo  DAZUVO's own model server (OpenAI-style API; DAZUVO_AI_BASE_URL, DAZUVO_AI_API_KEY)
 *   test    a labelled echo for development and tests, never available in production
 *
 * Adding another provider means writing an adapter (see adapters/compatible.ts)
 * and adding it here, with its keys read from server environment variables.
 */
function testConnectionAllowed() {
  return process.env.NODE_ENV !== 'production' && process.env.DAZUVO_TEST_AI === 'true';
}

const FACTORIES: Record<string, () => AiConnection> = {
  dazuvo: () => compatibleConnection('dazuvo', 'DAZUVO model server', modelServerConfig()),
  test: () =>
    testConnectionAllowed()
      ? { id: 'test', label: 'Test provider (not AI, development only)', configured: true, supportsWebSearch: true, isTest: true, offers: ['chat'], chat: createTestChat() }
      : { id: 'test', label: 'Test provider (not AI, development only)', configured: false, supportsWebSearch: true, isTest: true, offers: ['chat'] },
};

export const CONNECTION_IDS = Object.keys(FACTORIES);

export function getConnection(id: string): AiConnection | null {
  return FACTORIES[id]?.() ?? null;
}

/** For administrators: every known connection and whether this deployment has it configured. */
export function listConnections(): AiConnection[] {
  return CONNECTION_IDS.map((id) => FACTORIES[id]!());
}
