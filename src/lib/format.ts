import { cache } from 'react';

/** How a person wants dates and times shown (Settings → General). */
export type FormatPrefs = { timeZone: string; date: 'dmy' | 'mdy' | 'ymd'; time: '12h' | '24h' };
export const DEFAULT_FORMAT: FormatPrefs = { timeZone: 'UTC', date: 'dmy', time: '24h' };

// One holder per server request (React's cache is request-scoped). The session
// loader fills it in from the signed-in person's profile, before any page renders
// a date. Outside a server request (in the browser) it is always the default.
const holder = typeof cache === 'function' ? cache((): { prefs: FormatPrefs } => ({ prefs: DEFAULT_FORMAT })) : () => ({ prefs: DEFAULT_FORMAT });

export function setFormatPrefs(prefs: FormatPrefs) {
  holder().prefs = prefs;
}

export function formatPrefs(): FormatPrefs {
  return holder().prefs;
}

export function relativeTime(iso: string, now = Date.now()): string {
  const diff = Math.round((now - new Date(iso).getTime()) / 1000);
  if (diff < 45) return 'just now';
  const m = Math.round(diff / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} d ago`;
  return formatDate(new Date(iso), d > 300);
}

export function shortDate(iso: string | null | undefined) {
  if (!iso) return '—';
  return formatDate(new Date(iso), true);
}

/** A time of day, in the person's timezone and clock format: “14:05” or “2:05 pm”. */
export function shortTime(iso: string | null | undefined) {
  if (!iso) return '—';
  const p = formatPrefs();
  return new Date(iso).toLocaleTimeString(p.time === '12h' ? 'en-US' : 'en-GB', { hour: 'numeric', minute: '2-digit', hour12: p.time === '12h', timeZone: p.timeZone });
}

/** A date and time: “19 Dec 2026, 14:05”. */
export function dateTime(iso: string | null | undefined) {
  if (!iso) return '—';
  return `${shortDate(iso)}, ${shortTime(iso)}`;
}

function formatDate(d: Date, withYear: boolean) {
  const p = formatPrefs();
  if (p.date === 'ymd') {
    const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: p.timeZone }).format(d);
    return withYear ? parts : parts.slice(5);
  }
  return d.toLocaleDateString(p.date === 'mdy' ? 'en-US' : 'en-GB', { day: 'numeric', month: 'short', year: withYear ? 'numeric' : undefined, timeZone: p.timeZone });
}

const NOUN: Record<string, string> = {
  workspace: 'the workspace',
  business_profile: 'business details',
  offering: 'product or service',
  audience_segment: 'audience',
  brand_profile: 'brand details',
  brand_color: 'brand colour',
  marketing_profile: 'marketing details',
  marketing_objective: 'objective',
  knowledge_item: 'knowledge item',
  project: 'project',
  asset: 'file',
  member: 'team membership',
  workspace_invitation: 'invitation',
};

const VERB: Record<string, string> = { created: 'added', updated: 'updated', deleted: 'removed' };

/** "updated brand details", "added project “Spring launch”". */
export function describeActivity(action: string, label?: string | null): string {
  const [entity = '', op = ''] = action.split('.');
  const verb = entity === 'member' && op === 'created' ? 'joined' : (VERB[op] ?? op);
  if (entity === 'member') return op === 'created' ? 'joined the workspace' : op === 'deleted' ? 'left the workspace' : 'changed a role';
  if (entity === 'workspace_invitation') return op === 'created' ? 'invited a teammate' : 'updated an invitation';
  if (entity === 'project' && op === 'created') return `created project${label ? ` “${label}”` : ''}`;
  const noun = NOUN[entity] ?? entity.replace(/_/g, ' ');
  const named = label && ['offering', 'audience_segment', 'marketing_objective', 'knowledge_item', 'project', 'asset'].includes(entity) ? ` “${label}”` : '';
  return `${verb} ${noun}${named}`;
}

export function firstName(name: string | null | undefined, fallback = 'there') {
  return name?.trim() ? name.trim().split(/\s+/)[0]! : fallback;
}
