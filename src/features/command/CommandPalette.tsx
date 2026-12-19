'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LATER, MORE, NAV } from '@/features/workspace/modules';
import { searchWorkspaceAction, type SearchHit } from '@/features/workspace/actions';
import { searchConversationsAction } from '@/features/intelligence/actions';
import type { ConversationSummary } from '@/features/intelligence/queries';
import { routeIntent } from './intents';
import { IconArrowRight, IconChat, IconPlus, IconSearch, IconSpark } from '@/ui/Icons';

type Item = { id: string; group: string; label: string; hint?: string; href?: string; run?: () => void; icon?: 'go' | 'new' | 'ask' | 'hit' | 'chat' };

const CREATE: Item[] = [
  { id: 'c-conversation', group: 'Create', label: 'New conversation', href: '/app', icon: 'new' },
  { id: 'c-project', group: 'Create', label: 'New project', href: '/app/projects?new=1', icon: 'new' },
  { id: 'c-note', group: 'Create', label: 'Add a note to the Business Brain', href: '/app/brain?tab=knowledge&new=note', icon: 'new' },
  { id: 'c-upload', group: 'Create', label: 'Upload a file', href: '/app/library?upload=1', icon: 'new' },
  { id: 'c-invite', group: 'Create', label: 'Invite a teammate', href: '/app/workspace/members?invite=1', icon: 'new' },
];
const GO: Item[] = [...NAV.flatMap((g) => g.items), ...MORE, ...LATER].map((i) => ({
  id: `go-${i.key}`,
  group: 'Go to',
  label: i.label,
  hint: i.status === 'planned' ? 'Not available yet' : undefined,
  href: i.href,
  icon: 'go' as const,
}));

export function CommandPalette({ open, onClose, initialQuery, ai }: { open: boolean; onClose: () => void; initialQuery: string; ai: { connected: boolean } }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [active, setActive] = useState(0);
  const [searching, startSearch] = useTransition();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setQ(initialQuery);
      setHits([]);
      setConversations([]);
      setActive(0);
      requestAnimationFrame(() => input.current?.focus());
    } else if (!open && d.open) d.close();
  }, [open, initialQuery]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits([]);
      setConversations([]);
      return;
    }
    const t = setTimeout(
      () =>
        startSearch(async () => {
          const [h, c] = await Promise.all([searchWorkspaceAction(term), searchConversationsAction(term)]);
          setHits(h);
          setConversations(c);
        }),
      180,
    );
    return () => clearTimeout(t);
  }, [q]);

  const items = useMemo<Item[]>(() => {
    const term = q.trim().toLowerCase();
    const match = (i: Item) => !term || i.label.toLowerCase().includes(term);
    const intent = term ? routeIntent(q) : null;
    const list: Item[] = [];
    if (intent) list.push({ id: 'intent', group: 'Suggested', label: intent.label, hint: intent.hint, href: intent.href, icon: 'new' });
    if (ai.connected && term.length >= 3) {
      list.push({ id: 'ask', group: 'Suggested', label: `Start a conversation: “${q.trim().slice(0, 60)}”`, href: `/app?q=${encodeURIComponent(q.trim().slice(0, 2000))}`, icon: 'ask' });
    }
    list.push(...conversations.map((c) => ({ id: `cv-${c.id}`, group: 'Conversations', label: c.title, hint: c.archived ? 'Archived' : c.mode === 'research' ? 'Research' : undefined, href: `/app/c/${c.id}`, icon: 'chat' as const })));
    list.push(...hits.map((h) => ({ id: `h-${h.type}-${h.id}`, group: 'In this workspace', label: h.title, hint: h.detail, href: h.href, icon: 'hit' as const })));
    list.push(...GO.filter(match), ...CREATE.filter(match));
    return list;
  }, [q, hits, conversations, ai.connected]);

  useEffect(() => setActive(0), [items.length]);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    if (item.run) return item.run();
    if (item.href) {
      onClose();
      router.push(item.href);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(items[active]);
    }
  };

  useEffect(() => {
    document.getElementById(`cmd-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  let lastGroup = '';
  return (
    <dialog ref={ref} className="dialog cmd" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-label="Command menu">
      <div className="cmd__bar">
        <IconSearch />
        <input
          ref={input}
          className="cmd__input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search conversations and your workspace, or type a command…"
          role="combobox"
          aria-expanded="true"
          aria-controls="cmd-list"
          aria-activedescendant={items[active] ? `cmd-${active}` : undefined}
          aria-autocomplete="list"
          maxLength={200}
        />
        {searching && <span className="spin cmd__spin" aria-label="Searching" />}
        <kbd className="kbd">Esc</kbd>
      </div>
      <ul className="cmd__list" id="cmd-list" role="listbox" aria-label="Results">
        {items.length === 0 && <li className="cmd__empty">No matches. Try a page name, or a command like “new project”.</li>}
        {items.map((item, i) => {
          const header = item.group !== lastGroup ? item.group : null;
          lastGroup = item.group;
          return (
            <li key={item.id} role="presentation">
              {header && (
                <p className="eyebrow cmd__group" role="presentation">
                  {header}
                </p>
              )}
              <div
                id={`cmd-${i}`}
                role="option"
                aria-selected={i === active}
                className="cmd__item"
                onMouseMove={() => setActive(i)}
                onClick={() => choose(item)}
              >
                <span className="cmd__icon" aria-hidden="true">
                  {item.icon === 'new' ? <IconPlus /> : item.icon === 'ask' ? <IconSpark /> : item.icon === 'chat' ? <IconChat /> : <IconArrowRight />}
                </span>
                <span className="cmd__label">{item.label}</span>
                {item.hint && <span className="cmd__hint">{item.hint}</span>}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="cmd__foot">
        <span>
          <kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> to move
        </span>
        <span>
          <kbd className="kbd">↵</kbd> to open
        </span>
      </div>
    </dialog>
  );
}
