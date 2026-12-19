'use client';

import { usePathname } from 'next/navigation';

export type ConsoleGroup = { label: string; items: { href: string; label: string }[] };

/**
 * Section navigation for Settings and Workspace: a short labelled list beside the
 * page on wide screens, a scrolling row of links above it on narrow ones.
 */
export function ConsoleNav({ label, groups }: { label: string; groups: ConsoleGroup[] }) {
  const path = usePathname();
  return (
    <nav className="console__nav" aria-label={label}>
      {groups.map((g) => (
        <div className="console__group" key={g.label}>
          <p className="console__label">{g.label}</p>
          <ul role="list">
            {g.items.map((i) => {
              const current = path === i.href || path.startsWith(`${i.href}/`);
              return (
                <li key={i.href}>
                  <a href={i.href} className="console__link" aria-current={current ? 'page' : undefined}>
                    {i.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
