/**
 * RunPod Serverless rules: addresses and the /health reading (no server
 * imports, so the unit tests can use them). The OpenAI-style address of an endpoint running the
 * vLLM worker is https://api.runpod.ai/v2/<endpoint id>/openai/v1; its status
 * is at https://api.runpod.ai/v2/<endpoint id>/health.
 */

const SHAPE = /^(.*\/v2\/[A-Za-z0-9_-]{1,64})\/openai\/v1\/?$/;

/** The endpoint's own address (where /health is), from its OpenAI-style address. */
export function runpodRoot(baseUrl: string): string {
  const m = SHAPE.exec(baseUrl.trim());
  return m ? m[1]! : baseUrl.replace(/\/+$/, '').replace(/\/openai\/v1$/, '');
}

/**
 * Why an address can't be a RunPod Serverless endpoint, or null. Outside
 * development it must be on api.runpod.ai, so the RunPod key is only ever
 * sent to RunPod.
 */
export function runpodUrlProblem(raw: string, production = process.env.NODE_ENV === 'production'): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'Enter the endpoint’s full address.';
  }
  if (!SHAPE.test(url.pathname)) return 'Use the endpoint’s OpenAI address: https://api.runpod.ai/v2/<endpoint ID>/openai/v1.';
  if (production && url.hostname !== 'api.runpod.ai') return 'RunPod Serverless addresses are on api.runpod.ai.';
  return null;
}

export type RunpodHealth = {
  jobs?: { inProgress?: unknown; inQueue?: unknown };
  workers?: { idle?: unknown; running?: unknown };
};

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

/** Requests being answered and waiting, as RunPod's /health reports them. RunPod reports no cache figure. */
export function runpodLoad(h: RunpodHealth) {
  return { running: count(h.jobs?.inProgress), waiting: count(h.jobs?.inQueue), kvCache: null };
}
