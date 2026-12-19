const SECTIONS = [
  { href: '/admin/ai', label: 'Models and routing' },
  { href: '/admin/ai/providers', label: 'Providers and deployments' },
  { href: '/admin/ai/prices', label: 'Prices' },
  { href: '/admin/ai/usage', label: 'Usage and costs' },
] as const;

/** Sections of AI administration. */
export function AiNav({ current }: { current: (typeof SECTIONS)[number]['href'] }) {
  return (
    <nav className="tabs" aria-label="AI administration" style={{ marginBottom: 32 }}>
      {SECTIONS.map((s) => (
        <a key={s.href} href={s.href} aria-current={s.href === current ? 'page' : undefined}>
          {s.label}
        </a>
      ))}
    </nav>
  );
}
