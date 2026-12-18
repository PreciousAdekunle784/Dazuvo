import 'server-only';
import { serverRoot, vllmLoad } from '../prometheus';
import { AiProviderError, type ServerProbe } from '../types';

/**
 * vLLM serves the OpenAI-style API (handled by the compatible adapter) and, at
 * its root, /health (the server and engine are alive) and Prometheus /metrics.
 * vLLM's own --api-key doesn't cover those two paths, so the runbook puts them
 * behind the same key at the reverse proxy; DAZUVO sends the key to both.
 */
export function vllmProbe(config: { baseUrl: string; apiKey?: string }): ServerProbe {
  const root = serverRoot(config.baseUrl);
  const headers: HeadersInit = config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {};
  const get = async (path: string, signal: AbortSignal) => {
    try {
      return await fetch(`${root}${path}`, { headers, signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]), cache: 'no-store' });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'TimeoutError') throw new AiProviderError('The server took too long to answer.', 'unavailable');
      throw new AiProviderError('DAZUVO couldn’t reach the server.', 'unavailable');
    }
  };
  return {
    async health(signal) {
      const res = await get('/health', signal);
      if (res.status === 401 || res.status === 403) throw new AiProviderError('The server refused DAZUVO’s credentials.', 'auth');
      if (!res.ok) throw new AiProviderError(`The server reported itself unhealthy (HTTP ${res.status}).`, 'unavailable');
    },
    async metrics(signal) {
      const res = await get('/metrics', signal);
      if (!res.ok) throw new AiProviderError(`The server’s metrics weren’t available (HTTP ${res.status}).`, 'unavailable');
      const text = await res.text();
      if (text.length > 5_000_000) throw new AiProviderError('The server’s metrics were too large to read.', 'failed');
      return vllmLoad(text);
    },
  };
}
