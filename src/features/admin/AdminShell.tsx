'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/users', label: 'Users' },
  { href: '/admin/registration', label: 'Registration' },
  { href: '/admin/invitations', label: 'Invitations' },
  { href: '/admin/workspaces', label: 'Workspaces' },
  { href: '/admin/ai', label: 'AI models' },
  { href: '/admin/billing', label: 'Plans and billing' },
  { href: '/admin/audit', label: 'Audit log' },
];

const active = (path: string, href: string) => (href === '/admin' ? path === '/admin' : path === href || path.startsWith(`${href}/`));

export function AdminShell({ email, children }: { email: string; children: ReactNode }) {
  const path = usePathname();
  const current = LINKS.filter((l) => active(path, l.href)).at(-1);
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <div className="shell shell--admin">
        <aside className="sidebar" aria-label="Admin navigation">
          <a href="/admin" className="sidebar__brand" aria-label="DAZUVO platform admin">
            <img src="/brand/dazuvo-logo.png" alt="DAZUVO" width={1079} height={203} />
          </a>
          <p className="admin-badge">Platform admin</p>
          <nav aria-label="Admin">
            <ul className="nav-list" role="list">
              {LINKS.map((l) => (
                <li key={l.href}>
                  <a className="nav-item" href={l.href} aria-current={active(path, l.href) ? 'page' : undefined}>
                    <span className="nav-item__label">{l.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="sidebar__foot stack" style={{ gap: 8 }}>
            <a className="btn btn--secondary btn--sm" href="/app">
              Back to workspace
            </a>
            <p className="small faint" style={{ overflowWrap: 'anywhere' }}>
              {email}
            </p>
          </div>
        </aside>
        <div className="main">
          <header className="topbar">
            <a href="/admin" className="topbar__mobile-brand" aria-label="DAZUVO platform admin">
              <img src="/brand/dazuvo-logo.png" alt="DAZUVO" width={1079} height={203} />
            </a>
            <div className="topbar__crumbs">
              <span>Platform admin</span>
              <span aria-hidden="true">/</span>
              <strong>{current?.label ?? 'Admin'}</strong>
            </div>
            <a className="btn btn--quiet btn--sm admin-back" href="/app">
              Workspace
            </a>
          </header>
          <nav className="tabs admin-tabs" aria-label="Admin sections">
            {LINKS.map((l) => (
              <a key={l.href} href={l.href} aria-current={active(path, l.href) ? 'page' : undefined}>
                {l.label}
              </a>
            ))}
          </nav>
          <main id="main" className="content" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>
    </>
  );
}
