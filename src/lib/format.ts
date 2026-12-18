export function relativeTime(iso: string, now = Date.now()): string {
  const diff = Math.round((now - new Date(iso).getTime()) / 1000);
  if (diff < 45) return 'just now';
  const m = Math.round(diff / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d > 300 ? 'numeric' : undefined });
}

export function shortDate(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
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
