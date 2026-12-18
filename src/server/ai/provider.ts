import 'server-only';

/**
 * DAZUVO's AI layer.
 *
 *   types.ts        provider-neutral interfaces: chat, speech-to-text, text-to-speech, realtime voice
 *   connections.ts  the provider connections this deployment can reach (keys in environment variables)
 *   adapters/       one file per provider API (compatible.ts: DAZUVO's own OpenAI-style model server)
 *   catalog.ts      the model registry, DAZUVO Auto routing and usage records
 *
 * Models are rows in `ai_models` that administrators manage. A model is offered
 * only when it is enabled and its connection is configured, so nothing is shown
 * as available that can't answer.
 */
export * from './types';
export { getConnection, listConnections, CONNECTION_IDS } from './connections';
export { loadCatalog, loadAiSettings, resolveModel, recordAiEvent, classify, capabilitiesOf, enabledModels, isUsable as isUsableConnection, type ModelRow } from './catalog';
