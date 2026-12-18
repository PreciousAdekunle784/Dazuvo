export function LibraryTabs({ tab }: { tab: 'files' | 'saved' | 'knowledge' }) {
  return (
    <nav className="tabs" aria-label="Library sections">
      <a href="/app/library" aria-current={tab === 'files' ? 'page' : undefined}>
        Files
      </a>
      <a href="/app/library?tab=saved" aria-current={tab === 'saved' ? 'page' : undefined}>
        Saved conversations
      </a>
      <a href="/app/library?tab=knowledge" aria-current={tab === 'knowledge' ? 'page' : undefined}>
        Knowledge
      </a>
    </nav>
  );
}
