import 'server-only';

/**
 * DAZUVO's AI layer.
 *
 *   types.ts        provider-neutral interfaces: chat, speech-to-text, text-to-speech, realtime voice
 *   connections.ts  the provider registry: built-in, admin-registered (ai_providers) and test providers
 *   adapters/       one file per provider API (compatible.ts: OpenAI-style servers such as vLLM)
 *   routing.ts      hybrid routing: deployment order by strategy and health, failover, passive health
 *   health.ts       active provider checks and model discovery
 *   catalog.ts      the model registry, DAZUVO Auto, model resolution and usage records
 *
 * Models are rows in `ai_models` that administrators manage, each with one or
 * more deployments. A model is offered only when it is enabled and at least one
 * deployment can serve it under the routing strategy, so nothing is shown as
 * available that can't answer.
 */
export * from './types';
export { loadConnections, invalidateConnections, TEST_ID, type Registry } from './connections';
export {
  loadCatalog,
  loadAiSettings,
  loadRoutingContext,
  deploymentsOf,
  resolveModel,
  recordAiEvent,
  classify,
  capabilitiesOf,
  enabledModels,
  providerReady,
  type ModelRow,
  type Resolved,
  type RoutingContext,
} from './catalog';
export { streamChat, isUsable, STRATEGIES, STRATEGY_LABEL, asStrategy, MAX_ATTEMPTS, type Deployment, type Outcome, type Strategy } from './routing';
export { checkProvider, pollProviders, type HealthCheck } from './health';
