'use client';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { IconDots, IconStar } from '@/ui/Icons';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { deleteConversationAction, renameConversationAction, setArchivedAction, setSavedAction } from './actions';

type Conv = { id: string; title: string; mode: 'chat' | 'research'; saved: boolean; archived: boolean };

/** Title (click to rename), saved state and the conversation menu. */
export function ConversationHeader({ conversation, actions }: { conversation: Conv; actions?: ReactNode }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(conversation.title);
  const [saved, setSaved] = useState(conversation.saved);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const menu = useRef<HTMLDetailsElement>(null);

  const commit = (value: string) => {
    setEditing(false);
    const next = value.replace(/\s+/g, ' ').trim();
    if (!next || next === conversation.title) return setTitle(conversation.title);
    setTitle(next);
    start(async () => {
      const r = await renameConversationAction(conversation.id, next);
      if (!r.ok) {
        setError(r.message);
        setTitle(conversation.title);
      } else router.refresh();
    });
  };

  const closeMenu = () => menu.current?.removeAttribute('open');

  return (
    <header className="dz-convo__head">
      <div className="dz-convo__title">
        {editing ? (
          <input
            className="dz-title-input"
            defaultValue={title}
            maxLength={120}
            autoFocus
            aria-label="Conversation name"
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit(e.currentTarget.value);
              if (e.key === 'Escape') setEditing(false);
            }}
          />
        ) : (
          <h1>
            <button type="button" className="dz-title-btn" onClick={() => setEditing(true)} title="Rename">
              {title}
            </button>
          </h1>
        )}
        {conversation.mode === 'research' && <span className="dz-tag">Research</span>}
        {error && (
          <span className="dz-convo__error" role="alert">
            {error}
          </span>
        )}
      </div>
      <div className="dz-convo__tools">
        <button
          type="button"
          className="dz-icon-btn"
          data-on={saved ? '' : undefined}
          aria-pressed={saved}
          aria-label={saved ? 'Remove from saved' : 'Save conversation'}
          title={saved ? 'Saved' : 'Save'}
          disabled={pending}
          onClick={() => {
            const next = !saved;
            setSaved(next);
            start(async () => {
              await setSavedAction(conversation.id, next);
              router.refresh();
            });
          }}
        >
          <IconStar />
        </button>
        {actions}
        <details className="menu" ref={menu}>
          <summary className="dz-icon-btn" aria-label="Conversation menu">
            <IconDots />
          </summary>
          <div className="menu__list dz-menu">
            <button
              type="button"
              className="menu__item"
              onClick={() => {
                closeMenu();
                setEditing(true);
              }}
            >
              Rename
            </button>
            <button
              type="button"
              className="menu__item"
              onClick={() => {
                closeMenu();
                start(async () => {
                  await setArchivedAction(conversation.id, !conversation.archived);
                  router.refresh();
                });
              }}
            >
              {conversation.archived ? 'Restore from archive' : 'Archive'}
            </button>
            <div className="menu__sep" />
            <form action={deleteConversationAction}>
              <input type="hidden" name="id" value={conversation.id} />
              <ConfirmButton message="Delete this conversation and all its messages? This can’t be undone." className="menu__item menu__item--danger">
                Delete
              </ConfirmButton>
            </form>
          </div>
        </details>
      </div>
    </header>
  );
}
