/** Routing strategies for hybrid infrastructure (shared by the server and admin forms). */
export const STRATEGIES = ['self_hosted_first', 'provider_first', 'self_hosted_only'] as const;
export type Strategy = (typeof STRATEGIES)[number];
export const STRATEGY_LABEL: Record<Strategy, string> = {
  self_hosted_first: 'DAZUVO’s servers first, then approved external providers',
  provider_first: 'Approved external providers first, then DAZUVO’s servers',
  self_hosted_only: 'DAZUVO’s servers only',
};
export const asStrategy = (v: string | null | undefined): Strategy | null => ((STRATEGIES as readonly string[]).includes(v ?? '') ? (v as Strategy) : null);

/** Why a provider can't take requests yet ('' when it can), for labels. */
export function providerState(c: { configured: boolean; enabled: boolean; authorised: boolean }) {
  if (!c.configured) return 'not configured';
  if (!c.enabled) return 'switched off';
  if (!c.authorised) return 'awaiting approval';
  return '';
}

/** A server's reported load in words. Figures it didn't report are left out. */
export function loadText(l: { running: number | null; waiting: number | null; kvCache: number | null }) {
  return [
    l.running !== null && `${l.running} running`,
    l.waiting !== null && `${l.waiting} waiting`,
    l.kvCache !== null && `KV cache ${Math.round(l.kvCache * 100)}% used`,
  ]
    .filter(Boolean)
    .join(' · ') || 'not reported';
}
