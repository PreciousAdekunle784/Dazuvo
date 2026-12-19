/**
 * Deterministic command routing: plain keyword rules, no model. It turns
 * phrases like "new project spring launch" into an action the user confirms.
 */
export type Intent = { label: string; href: string; hint: string };

const rules: { re: RegExp; make: (m: RegExpMatchArray) => Intent }[] = [
  {
    re: /^(?:new|create|start|add)\s+(?:a\s+)?project(?:\s+(?:called|named))?\s*(.*)$/i,
    make: (m) => ({ label: m[1] ? `Create project “${m[1].trim()}”` : 'Create a project', href: `/app/projects?new=1${m[1] ? `&name=${encodeURIComponent(m[1].trim())}` : ''}`, hint: 'Projects' }),
  },
  {
    re: /^(?:new|add|write|create)\s+(?:a\s+)?note(?:\s+(?:about|on))?\s*(.*)$/i,
    make: (m) => ({ label: m[1] ? `Add note “${m[1].trim()}”` : 'Add a note', href: `/app/brain?tab=knowledge&new=note${m[1] ? `&title=${encodeURIComponent(m[1].trim())}` : ''}`, hint: 'Business Brain' }),
  },
  {
    re: /^(?:add|save)\s+(?:a\s+)?link\s*(.*)$/i,
    make: (m) => ({ label: 'Save a link', href: `/app/brain?tab=knowledge&new=link${m[1] ? `&url=${encodeURIComponent(m[1].trim())}` : ''}`, hint: 'Business Brain' }),
  },
  { re: /^(?:upload|add)\s+(?:a\s+)?(?:file|document|doc|pdf)/i, make: () => ({ label: 'Upload a file', href: '/app/library?upload=1', hint: 'Library' }) },
  { re: /^(?:invite|add)\s+(?:a\s+)?(?:teammate|team ?member|colleague|user)\s*(.*)$/i, make: (m) => ({ label: 'Invite a teammate', href: `/app/workspace/members?invite=1${m[1] && m[1].includes('@') ? `&email=${encodeURIComponent(m[1].trim())}` : ''}`, hint: 'Team' }) },
  { re: /^(?:add|new)\s+(?:an?\s+)?(?:product|service|offering)\s*(.*)$/i, make: (m) => ({ label: m[1] ? `Add offering “${m[1].trim()}”` : 'Add a product or service', href: `/app/brain?tab=offerings&new=1${m[1] ? `&name=${encodeURIComponent(m[1].trim())}` : ''}`, hint: 'Business Brain' }) },
  { re: /^(?:add|new)\s+(?:an?\s+)?(?:audience|segment|persona)\s*(.*)$/i, make: (m) => ({ label: m[1] ? `Add audience “${m[1].trim()}”` : 'Add an audience', href: `/app/brain?tab=audience&new=1${m[1] ? `&name=${encodeURIComponent(m[1].trim())}` : ''}`, hint: 'Business Brain' }) },
  { re: /^(?:edit|update|change)\s+(?:my\s+|the\s+)?brand/i, make: () => ({ label: 'Edit brand details', href: '/app/brain?tab=brand', hint: 'Business Brain' }) },
];

export function routeIntent(input: string): Intent | null {
  const q = input.trim();
  for (const r of rules) {
    const m = q.match(r.re);
    if (m) return r.make(m);
  }
  return null;
}
