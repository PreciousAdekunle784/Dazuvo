/**
 * Reads the Prometheus text format (what vLLM serves at /metrics) and picks out
 * the load figures DAZUVO routes on. No imports, so unit tests can load it.
 *
 *   vllm:num_requests_running   requests being generated now
 *   vllm:num_requests_waiting   requests queued on the server
 *   vllm:kv_cache_usage_perc    KV-cache use, 0–1 (older vLLM: vllm:gpu_cache_usage_perc)
 */

/** Every sample, by metric name. Labels are kept apart so callers can sum or take the largest. */
export function parsePrometheus(text: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    // name{labels} value [timestamp]; label values may contain spaces, so skip past the closing brace.
    const brace = line.indexOf('{');
    const nameEnd = brace === -1 ? line.search(/\s/) : brace;
    if (nameEnd <= 0) continue;
    const name = line.slice(0, nameEnd);
    const rest = brace === -1 ? line.slice(nameEnd) : line.slice(line.lastIndexOf('}') + 1);
    const value = Number(rest.trim().split(/\s+/)[0]);
    if (!Number.isFinite(value)) continue;
    const list = out.get(name);
    if (list) list.push(value);
    else out.set(name, [value]);
  }
  return out;
}

const sum = (xs: number[] | undefined) => (xs?.length ? xs.reduce((a, b) => a + b, 0) : null);
const max = (xs: number[] | undefined) => (xs?.length ? Math.max(...xs) : null);

/** Load figures from a vLLM /metrics page. A figure the server doesn't report is null, never guessed. */
export function vllmLoad(text: string): { running: number | null; waiting: number | null; kvCache: number | null } {
  const m = parsePrometheus(text);
  const running = sum(m.get('vllm:num_requests_running'));
  const waiting = sum(m.get('vllm:num_requests_waiting'));
  const kv = max(m.get('vllm:kv_cache_usage_perc') ?? m.get('vllm:gpu_cache_usage_perc'));
  return {
    running: running === null ? null : Math.max(0, Math.round(running)),
    waiting: waiting === null ? null : Math.max(0, Math.round(waiting)),
    kvCache: kv === null ? null : Math.min(1, Math.max(0, kv)),
  };
}

/** A vLLM server's root (where /health and /metrics live) from its API address, which usually ends in /v1. */
export function serverRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
}
