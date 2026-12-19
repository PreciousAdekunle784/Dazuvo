'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { NAV } from './modules';
import { NAV_ICONS } from './icons';
import { switchWorkspaceAction } from './actions';
import { removeConversationAction } from '@/features/intelligence/actions';
import { CommandPalette } from '@/features/command/CommandPalette';
import { NOT_CONNECTED, type AiCatalog } from '@/lib/ai';
import type { UsageSnapshot } from '@/lib/usage';
import { UsageProvider } from '@/features/usage/Usage';
import { IconChat, IconCheck, IconChevron, IconClose, IconCompose, IconMenu, IconPlus, IconSearch, IconSidebar, IconTrash } from '@/ui/Icons';
import { BrandLogo } from '@/ui/BrandLogo';

export type ShellUser = { name: string; email: string; isAdmin: boolean; avatar?: string | null; usagePopups?: boolean };
export type ShellWorkspace = { id: string; name: string; role: string };
export type ShellConversation = { id: string; title: string; mode: 'chat' | 'research'; saved: boolean };
export type ShellAi = AiCatalog;

type ShellCtx = { openPalette: (q?: string) => void; ai: ShellAi; panelOpen: boolean; setPanelOpen: (open: boolean) => void };
const Ctx = createContext<ShellCtx>({ openPalette: () => {}, ai: NOT_CONNECTED, panelOpen: false, setPanelOpen: () => {} });
export const useShell = () => useContext(Ctx);
/** Kept for existing pages that open search. */
export const usePalette = () => ({ open: useContext(Ctx).openPalette });

function initials(name: string, email: string) {
  const parts = (name.trim() || email).split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

/** A conversation in the sidebar, with a delete button that shows on hover and keyboard focus. */
function RecentItem({ conversation: c, current }: { conversation: ShellConversation; current: boolean }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  async function remove() {
    if (!window.confirm(`Delete “${c.title}” and all its messages? This can’t be undone.`)) return;
    setDeleting(true);
    const r = await removeConversationAction(c.id);
    if (!r.ok) {
      setDeleting(false);
      window.alert(r.message);
      return;
    }
    // Deleting the open conversation leaves it for a new one; otherwise the list just updates.
    if (current) router.push('/app?deleted=1');
    else router.refresh();
  }
  return (
    <li className="dz-recent__row" data-deleting={deleting ? '' : undefined}>
      <a className="dz-recent__item" href={`/app/c/${c.id}`} aria-current={current ? 'page' : undefined}>
        <span className="dz-ellipsis">{c.title}</span>
        {c.mode === 'research' && <span className="dz-tag">Research</span>}
      </a>
      <button type="button" className="dz-recent__delete" onClick={() => void remove()} disabled={deleting} aria-label={`Delete conversation “${c.title}”`} title="Delete">
        <IconTrash />
      </button>
    </li>
  );
}

function isActive(path: string, href: string) {
  return path === href || path.startsWith(`${href}/`);
}

const WS_ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', billing: 'Billing' };

function WorkspaceSwitcher({ current, workspaces }: { current: ShellWorkspace; workspaces: ShellWorkspace[] }) {
  return (
    <details className="menu dz-ws">
      <summary className="dz-ws__btn" aria-label={`Workspace: ${current.name}. Switch workspace`}>
        <span className="dz-ws__mark" aria-hidden="true">
          {current.name.trim()[0]?.toUpperCase()}
        </span>
        <span className="dz-ws__name">{current.name}</span>
        <IconChevron width={14} height={14} />
      </summary>
      <div className="menu__list menu__list--up dz-menu">
        <p className="eyebrow menu__label">Workspaces</p>
        {workspaces.map((w) => (
          <form action={switchWorkspaceAction} key={w.id}>
            <input type="hidden" name="workspaceId" value={w.id} />
            <button className="menu__item" type="submit" aria-current={w.id === current.id ? 'true' : undefined}>
              <span className="dz-ellipsis">{w.name}</span>
              <span className="dz-ws__role">{WS_ROLE[w.role] ?? w.role}</span>
              {w.id === current.id && <IconCheck width={16} height={16} />}
            </button>
          </form>
        ))}
        <div className="menu__sep" />
        <a className="menu__item" href="/app/workspace/overview">
          Workspace settings
        </a>
        <a className="menu__item" href="/app/workspace/overview#new">
          <IconPlus width={16} height={16} /> New workspace
        </a>
      </div>
    </details>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  return (
    <details className="menu dz-user">
      <summary className="dz-user__btn" aria-label="Account menu">
        <span className="avatar" aria-hidden="true">
          {user.avatar ? <img src={user.avatar} alt="" width={30} height={30} /> : initials(user.name, user.email)}
        </span>
        <span className="dz-user__name">{user.name || 'Your account'}</span>
      </summary>
      <div className="menu__list menu__list--up dz-menu">
        <p className="menu__label dz-menu__who">{user.email}</p>
        <a className="menu__item" href="/app/profile">
          My profile
        </a>
        <a className="menu__item" href="/app/settings/general">
          Settings
        </a>
        <a className="menu__item" href="/app/workspace/overview">
          Workspace
        </a>
        <a className="menu__item" href="/app/intelligence">
          All conversations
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

function Sidebar({
  path,
  user,
  workspace,
  workspaces,
  recent,
  rail,
  onToggleRail,
  onSearch,
  onClose,
}: {
  path: string;
  user: ShellUser;
  workspace: ShellWorkspace;
  workspaces: ShellWorkspace[];
  recent: ShellConversation[];
  rail: boolean;
  onToggleRail?: () => void;
  onSearch: () => void;
  onClose?: () => void;
}) {
  const tip = (label: string) => (rail ? { title: label, 'aria-label': label } : {});
  return (
    <>
      <div className="dz-side__top">
        <a href="/app" className="dz-side__brand" aria-label="DAZUVO home">
          <BrandLogo />
        </a>
        <a href="/app" className="dz-side__mark" aria-label="DAZUVO home">
          <BrandLogo mark />
        </a>
        {onToggleRail && (
          <button type="button" className="dz-icon-btn dz-side__toggle" onClick={onToggleRail} aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!rail} aria-controls="dz-side">
            <IconSidebar />
          </button>
        )}
        {onClose && (
          <button type="button" className="dz-icon-btn" onClick={onClose} aria-label="Close navigation">
            <IconClose />
          </button>
        )}
      </div>

      <div className="dz-side__primary">
        <a href="/app" className="dz-new" {...tip('New conversation')} aria-current={path === '/app' ? 'page' : undefined}>
          <IconCompose />
          <span className="dz-side__label">New conversation</span>
        </a>
        <button type="button" className="dz-nav" onClick={onSearch} {...tip('Search')} aria-keyshortcuts="Control+K Meta+K">
          <IconSearch />
          <span className="dz-side__label">Search</span>
        </button>
        <a href="/app/intelligence" className="dz-nav" {...tip('Intelligence')} aria-current={isActive(path, '/app/intelligence') || path.startsWith('/app/c/') ? 'page' : undefined}>
          <IconChat />
          <span className="dz-side__label">Intelligence</span>
        </a>
      </div>

      <nav className="dz-side__nav" aria-label="Workspace">
        {NAV.map((g) => (
          <div className="dz-group" key={g.group}>
            <ul role="list">
              {g.items.map((item) => {
                const Icon = NAV_ICONS[item.icon]!;
                return (
                  <li key={item.key}>
                    <a className="dz-nav" href={item.href} aria-current={isActive(path, item.href) ? 'page' : undefined} {...tip(item.label)}>
                      <Icon />
                      <span className="dz-side__label">{item.label}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}

        {!rail && recent.length > 0 && (
          <section className="dz-group dz-recent" aria-labelledby="dz-recent-label">
            <h2 className="dz-group__label" id="dz-recent-label">
              Recent
            </h2>
            <ul role="list">
              {recent.map((c) => (
                <RecentItem key={c.id} conversation={c} current={path === `/app/c/${c.id}`} />
              ))}
            </ul>
          </section>
        )}
      </nav>

      <div className="dz-side__foot">
        {!rail && <WorkspaceSwitcher current={workspace} workspaces={workspaces} />}
        <UserMenu user={user} />
      </div>
    </>
  );
}

export function Shell({
  user,
  workspace,
  workspaces,
  recent,
  ai,
  usage = null,
  motion = 'system',
  initialRail,
  children,
}: {
  user: ShellUser;
  workspace: ShellWorkspace;
  workspaces: ShellWorkspace[];
  recent: ShellConversation[];
  ai: ShellAi;
  /** The person's AI allowance in this workspace, from the server. */
  usage?: UsageSnapshot | null;
  /** The person's motion setting: 'reduce' turns off animation even if the system allows it. */
  motion?: 'system' | 'reduce';
  initialRail: boolean;
  children: ReactNode;
}) {
  const path = usePathname();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [initialQuery, setInitialQuery] = useState('');
  const [rail, setRail] = useState(initialRail);
  const [drawer, setDrawer] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  const openPalette = useCallback((q = '') => {
    setInitialQuery(q);
    setDrawer(false);
    setPaletteOpen(true);
  }, []);

  // The local time zone, so the server can greet people at the right time of day.
  useEffect(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) document.cookie = `dz_tz=${encodeURIComponent(tz)}; path=/; max-age=31536000; samesite=lax`;
    } catch {
      // Unknown: the greeting falls back to "Hello".
    }
  }, []);

  useEffect(() => {
    if (motion === 'reduce') document.documentElement.dataset.motion = 'reduce';
    else delete document.documentElement.dataset.motion;
  }, [motion]);

  const toggleRail = () => {
    setRail((r) => {
      document.cookie = `dz_rail=${r ? '0' : '1'}; path=/; max-age=31536000; samesite=lax`;
      return !r;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      if (e.key === 'Escape') setDrawer(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setDrawer(false);
    setPanelOpen(false);
  }, [path]);

  useEffect(() => {
    document.documentElement.style.overflow = drawer ? 'hidden' : '';
  }, [drawer]);

  const props = { path, user, workspace, workspaces, recent, onSearch: () => openPalette() };

  return (
    <Ctx.Provider value={{ openPalette, ai, panelOpen, setPanelOpen }}>
     <UsageProvider initial={ai.connected ? usage : null} popups={user.usagePopups !== false}>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <div className="dz" data-rail={rail ? '' : undefined} data-motion={motion === 'reduce' ? 'reduce' : undefined}>
        <aside className="dz-side" id="dz-side" aria-label="Navigation">
          <Sidebar {...props} rail={rail} onToggleRail={toggleRail} />
        </aside>

        <div className="dz-main">
          <header className="dz-mobilebar">
            <button type="button" className="dz-icon-btn" onClick={() => setDrawer(true)} aria-label="Open navigation" aria-expanded={drawer} aria-controls="dz-drawer">
              <IconMenu />
            </button>
            <a href="/app" className="dz-mobilebar__brand" aria-label="DAZUVO home">
              <BrandLogo />
            </a>
            <a href="/app" className="dz-icon-btn" aria-label="New conversation">
              <IconCompose />
            </a>
          </header>
          <main id="main" className="dz-sheet" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>

      <div className="dz-drawer" id="dz-drawer" data-open={drawer ? '' : undefined} aria-hidden={!drawer} inert={!drawer}>
        <div className="dz-drawer__scrim" onClick={() => setDrawer(false)} />
        <div className="dz-drawer__panel dz-side" role="dialog" aria-modal="true" aria-label="Navigation">
          {drawer && <Sidebar {...props} rail={false} onClose={() => setDrawer(false)} />}
        </div>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} initialQuery={initialQuery} ai={ai} />
     </UsageProvider>
    </Ctx.Provider>
  );
}
