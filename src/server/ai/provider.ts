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
 *   text.ts         the text path shared by the dashboard and the API
 *   images.ts       image generation and edits
 *   audio.ts        speech to text and text to speech for the API
 *   media.ts        private files: what models made and what callers uploaded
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
  imageCapabilitiesOf,
  audioCapabilitiesOf,
  type ImageCapabilities,
  type AudioCapabilities,
  type ModelRow,
  type Resolved,
  type RoutingContext,
} from './catalog';
export { streamChat, runOnDeployments, isUsable, STRATEGIES, STRATEGY_LABEL, asStrategy, MAX_ATTEMPTS, type Deployment, type Outcome, type Service, type Strategy } from './routing';
export { checkProvider, pollProviders, type HealthCheck } from './health';
