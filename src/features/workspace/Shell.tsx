'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { NAV } from './modules';
import { NAV_ICONS } from './icons';
import { switchWorkspaceAction } from './actions';
import { CommandPalette } from '@/features/command/CommandPalette';
import { IconChevron, IconSearch, IconOverview, IconBrain, IconProjects, IconCommand, IconMenu, IconClose, IconPlus, IconCheck } from '@/ui/Icons';

export type ShellUser = { name: string; email: string; isAdmin: boolean };
export type ShellWorkspace = { id: string; name: string; role: string };

const PaletteCtx = createContext<{ open: (q?: string) => void }>({ open: () => {} });
export const usePalette = () => useContext(PaletteCtx);

function initials(name: string, email: string) {
  const src = name.trim() || email;
  const parts = src.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

function isActive(path: string, href: string) {
  return href === '/app' ? path === '/app' : path === href || path.startsWith(`${href}/`);
}

function NavLinks({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  return (
    <>
      {NAV.map((g) => (
        <div className="nav-group" key={g.group}>
          <p className="eyebrow nav-group__label">{g.group}</p>
          <ul className="nav-list" role="list">
            {g.items.map((item) => {
              const Icon = NAV_ICONS[item.icon]!;
              return (
                <li key={item.key}>
                  <a className="nav-item" href={item.href} aria-current={isActive(path, item.href) ? 'page' : undefined} onClick={onNavigate}>
                    <Icon />
                    <span className="nav-item__label">{item.label}</span>
                    {item.status === 'planned' && <span className="nav-item__tag">Soon</span>}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
}

function WorkspaceSwitcher({ current, workspaces }: { current: ShellWorkspace; workspaces: ShellWorkspace[] }) {
  return (
    <details className="menu sidebar__ws">
      <summary className="ws-switch" aria-label={`Workspace: ${current.name}. Switch workspace`}>
        <span className="ws-switch__mark" aria-hidden="true">
          {current.name.trim()[0]?.toUpperCase()}
        </span>
        <span className="ws-switch__name">{current.name}</span>
        <IconChevron width={16} height={16} />
      </summary>
      <div className="menu__list" style={{ left: 0, right: 'auto', width: '100%' }}>
        <p className="eyebrow menu__label">Workspaces</p>
        {workspaces.map((w) => (
          <form action={switchWorkspaceAction} key={w.id}>
            <input type="hidden" name="workspaceId" value={w.id} />
            <button className="menu__item" type="submit" aria-current={w.id === current.id ? 'true' : undefined}>
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{w.name}</span>
              {w.id === current.id && <IconCheck width={16} height={16} />}
            </button>
          </form>
        ))}
        <div className="menu__sep" />
        <a className="menu__item" href="/app/settings?tab=workspaces">
          <IconPlus width={16} height={16} /> New workspace
        </a>
      </div>
    </details>
  );
}

function UserMenu({ user, up }: { user: ShellUser; up?: boolean }) {
  return (
    <details className="menu">
      <summary className="user-btn" aria-label="Account menu">
        <span className="avatar" aria-hidden="true">
          {initials(user.name, user.email)}
        </span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <span className="user-btn__name">{user.name || 'Your account'}</span>
          <span className="user-btn__email">{user.email}</span>
        </span>
      </summary>
      <div className={`menu__list ${up ? 'menu__list--up' : ''}`} style={up ? { width: '100%' } : undefined}>
        <a className="menu__item" href="/app/settings">
          Account settings
        </a>
        <a className="menu__item" href="/onboarding">
          Workspace setup
        </a>
        {user.isAdmin && (
          <a className="menu__item" href="/admin">
            Platform admin
          </a>
        )}
        <div className="menu__sep" />
        <form action="/auth/signout" method="post">
          <button className="menu__item" type="submit">
            Sign out
          </button>
        </form>
      </div>
    </details>
  );
}

const CRUMB: Record<string, string> = Object.fromEntries(NAV.flatMap((g) => g.items.map((i) => [i.href, i.label])));

export function Shell({ user, workspace, workspaces, children }: { user: ShellUser; workspace: ShellWorkspace; workspaces: ShellWorkspace[]; children: ReactNode }) {
  const path = usePathname();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [initialQuery, setInitialQuery] = useState('');
  const [sheet, setSheet] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const open = useCallback((q = '') => {
    setInitialQuery(q);
    setPaletteOpen(true);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    const onScroll = () => setScrolled(window.scrollY > 4);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => setSheet(false), [path]);

  const section = Object.keys(CRUMB)
    .filter((h) => isActive(path, h))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <PaletteCtx.Provider value={{ open }}>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <div className="shell">
        <aside className="sidebar" aria-label="Workspace navigation">
          <a href="/app" className="sidebar__brand" aria-label="DAZUVO overview">
            <img src="/brand/dazuvo-logo.png" alt="DAZUVO" width={1079} height={203} />
          </a>
          <WorkspaceSwitcher current={workspace} workspaces={workspaces} />
          <nav aria-label="Primary">
            <NavLinks path={path} />
          </nav>
          <div className="sidebar__foot">
            <UserMenu user={user} up />
          </div>
        </aside>
        <div className="main">
          <header className="topbar" data-scrolled={scrolled ? '' : undefined}>
            <a href="/app" className="topbar__mobile-brand" aria-label="DAZUVO overview">
              <img src="/brand/dazuvo-logo.png" alt="DAZUVO" width={1079} height={203} />
            </a>
            <div className="topbar__crumbs">
              <span>{workspace.name}</span>
              <span aria-hidden="true">/</span>
              <strong>{section ? CRUMB[section] : 'Workspace'}</strong>
            </div>
            <button type="button" className="cmd-trigger" onClick={() => open()} aria-label="Search or run a command" aria-keyshortcuts="Control+K Meta+K">
              <IconSearch />
              <span>Search, jump to or create…</span>
              <kbd className="kbd">⌘K</kbd>
            </button>
          </header>
          <main id="main" className="content" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>

      <div className="mobile-sheet" data-open={sheet ? '' : undefined} id="mobile-nav" aria-hidden={!sheet}>
        {sheet && (
          <>
            <WorkspaceSwitcher current={workspace} workspaces={workspaces} />
            <nav aria-label="All sections">
              <NavLinks path={path} onNavigate={() => setSheet(false)} />
            </nav>
            <div style={{ marginTop: 24 }}>
              <UserMenu user={user} up />
            </div>
          </>
        )}
      </div>
      <nav className="mobile-tabs" aria-label="Quick navigation">
        <a href="/app" aria-current={path === '/app' ? 'page' : undefined}>
          <IconOverview />
          Overview
        </a>
        <a href="/app/brain" aria-current={isActive(path, '/app/brain') ? 'page' : undefined}>
          <IconBrain />
          Brain
        </a>
        <button type="button" onClick={() => open()} aria-label="Open command menu">
          <IconCommand />
          Command
        </button>
        <a href="/app/projects" aria-current={isActive(path, '/app/projects') ? 'page' : undefined}>
          <IconProjects />
          Projects
        </a>
        <button type="button" onClick={() => setSheet((s) => !s)} aria-expanded={sheet} aria-controls="mobile-nav">
          {sheet ? <IconClose /> : <IconMenu />}
          {sheet ? 'Close' : 'More'}
        </button>
      </nav>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} initialQuery={initialQuery} />
    </PaletteCtx.Provider>
  );
}
