import 'server-only';
import { AiProviderError, type ServerProbe } from '../types';
import { runpodLoad, runpodRoot, type RunpodHealth } from './runpodRules';

/**
 * A RunPod Serverless endpoint running the vLLM worker. Chat goes to its
 * OpenAI-style address (the compatible adapter). Its health and load come from
 * the endpoint's /health, which reports jobs and workers without starting a
 * worker. DAZUVO never asks the endpoint for /models, because that is a job
 * and would start (and bill) a GPU worker every time the poll runs.
 */
export function runpodProbe(config: { baseUrl: string; apiKey?: string }): ServerProbe {
  const root = runpodRoot(config.baseUrl);
  const read = async (signal: AbortSignal): Promise<RunpodHealth> => {
    let res: Response;
    try {
      res = await fetch(`${root}/health`, {
        headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {},
        signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
        cache: 'no-store',
      });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'TimeoutError') throw new AiProviderError('RunPod took too long to answer.', 'unavailable');
      throw new AiProviderError('DAZUVO couldn’t reach RunPod.', 'unavailable');
    }
    if (res.status === 401 || res.status === 403) throw new AiProviderError('RunPod refused DAZUVO’s key. Check that the key can use this endpoint.', 'auth');
    if (res.status === 404) throw new AiProviderError('RunPod has no endpoint at this address. Check the endpoint ID.', 'unavailable');
    if (!res.ok) throw new AiProviderError(`RunPod reported a problem (HTTP ${res.status}).`, 'unavailable');
    return ((await res.json().catch(() => null)) ?? {}) as RunpodHealth;
  };
  return {
    async health(signal) {
      await read(signal);
    },
    async metrics(signal) {
      return runpodLoad(await read(signal));
    },
  };
}
