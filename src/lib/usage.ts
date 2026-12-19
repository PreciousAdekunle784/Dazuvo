/**
 * The AI allowance as the dashboard sees it. Everything here comes from the
 * server (the credit engine's own numbers); the browser only formats it and
 * counts down to a reset time the server set. Kept free of server imports so
 * client components and the unit tests can use it.
 */

export type LimitKind = 'hourly' | 'monthly';

export type UsageSnapshot = {
  tier: 'free' | 'paid';
  /** This person's allowance in this workspace for the current hour. `resetsAt` is null until the hour starts (the first accepted request). */
  hourly: { allowance: number; used: number; resetsAt: string | null };
  /** The workspace's allowance for the billing period. */
  monthly: { allowance: number; used: number; renewsAt: string };
  /** Added (granted or bought) credits left, which survive hourly and monthly resets. */
  purchased: { balance: number; usableAfterHourly: boolean };
  /** Set when the server would refuse an ordinary message right now, and why. */
  blocked: { reason: LimitKind; resetsAt: string | null } | null;
  /** Ways to add capacity that exist. Each stays false until checkout for it is built and switched on. */
  can: { upgrade: boolean; buyCredits: boolean; extend: boolean };
  /** The server's clock when this was read, so a countdown isn't thrown off by a wrong device clock. */
  serverNow: string;
};

/** What the server sent when it refused a request because the allowance is spent. */
export type LimitNotice = { reason: LimitKind; resetsAt: string | null };

/** Reads a refusal body from the dashboard's routes (`{ error: 'usage_limit_reached', reason, resets_at }`). */
export function limitFromBody(body: unknown): LimitNotice | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as { error?: unknown; reason?: unknown; resets_at?: unknown };
  if (b.error !== 'usage_limit_reached') return null;
  if (b.reason !== 'hourly' && b.reason !== 'monthly') return null;
  return { reason: b.reason, resetsAt: typeof b.resets_at === 'string' ? b.resets_at : null };
}

/** Reads the usage part of a refused send (`SendResult`). */
export function limitFromResult(r: { code?: string; usage?: { reason: string; resetsAt: string | null } }): LimitNotice | null {
  if (r.code !== 'usage_limit_reached' || !r.usage) return null;
  if (r.usage.reason !== 'hourly' && r.usage.reason !== 'monthly') return null;
  return { reason: r.usage.reason, resetsAt: r.usage.resetsAt };
}

const LIMIT_EVENT = 'dz:usage-limit';
const CHANGED_EVENT = 'dz:usage-changed';

/** Tells the dashboard the server refused a request because the allowance is spent. */
export function announceLimit(notice: LimitNotice) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<LimitNotice>(LIMIT_EVENT, { detail: notice }));
}

/** Tells the dashboard a request finished, so the indicator reads the allowance again. */
export function announceUsageChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED_EVENT));
}

export const USAGE_EVENTS = { limit: LIMIT_EVENT, changed: CHANGED_EVENT } as const;

/** A countdown: m:ss under an hour, h:mm:ss under two days, then days and hours. */
export function formatCountdown(ms: number) {
  const total = Math.max(Math.ceil(ms / 1000), 0);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (total >= 172800) return `${d} days ${h} h`;
  if (total >= 3600) return `${Math.floor(total / 3600)}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}

/** The same countdown in words, for screen readers. */
export function describeCountdown(ms: number) {
  const total = Math.max(Math.ceil(ms / 1000), 0);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (total >= 86400) {
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    return h ? `${plural(d, 'day')} ${plural(h, 'hour')}` : plural(d, 'day');
  }
  if (total >= 3600) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return m ? `${plural(h, 'hour')} ${plural(m, 'minute')}` : plural(h, 'hour');
  }
  if (total >= 60) return plural(Math.ceil(total / 60), 'minute');
  return plural(total, 'second');
}

/** The pop-up's words for a plan and a limit. The hourly wording is the brief's, word for word. */
export function limitCopy(tier: 'free' | 'paid', reason: LimitKind, can: UsageSnapshot['can']) {
  const addCapacity = tier === 'paid' ? can.buyCredits || can.extend : can.upgrade || can.buyCredits;
  if (tier === 'free') {
    return {
      title: 'Your usage limit has been reached',
      message:
        reason === 'hourly'
          ? 'You’ve used your available AI capacity for this session. Your free usage will reset automatically when the countdown ends.'
          : 'This workspace has used its free AI credits for this period. They renew automatically when the countdown ends.',
    };
  }
  // Until there's a way to add capacity, the paid wording doesn't offer one.
  return {
    title: 'You’ve reached your current usage limit',
    message:
      reason === 'hourly'
        ? addCapacity
          ? 'Your session allowance has been used. You can wait for your next reset or add more capacity to continue.'
          : 'Your session allowance has been used. It will reset automatically when the countdown ends.'
        : addCapacity
          ? 'This workspace has used its credits for this period. You can wait for them to renew or add more capacity to continue.'
          : 'This workspace has used its credits for this period. They renew automatically when the countdown ends.',
  };
}

/** How full an allowance is, from 0 to 1. */
export const share = (used: number, allowance: number) => (allowance > 0 ? Math.min(Math.max(used / allowance, 0), 1) : used > 0 ? 1 : 0);
