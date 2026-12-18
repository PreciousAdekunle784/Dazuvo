'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { IconArchive, IconStar, IconTrash } from '@/ui/Icons';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { deleteConversationAction, setArchivedAction, setSavedAction } from './actions';

type Row = { id: string; title: string; mode: 'chat' | 'research'; saved: boolean; archived: boolean; when: string };

export function ConversationList({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<unknown>) =>
    start(async () => {
      await fn();
      router.refresh();
    });

  return (
    <ul className="dz-list" role="list" aria-busy={pending}>
      {rows.map((c) => (
        <li key={c.id} className="dz-list__row">
          <a className="dz-list__item" href={`/app/c/${c.id}`}>
            <span className="dz-list__title">{c.title}</span>
            <span className="dz-list__meta">
              {c.mode === 'research' ? 'Research · ' : ''}
              {c.saved ? 'Saved · ' : ''}
              {c.when}
            </span>
          </a>
          <div className="dz-list__actions">
            <button type="button" className="dz-icon-btn" data-on={c.saved ? '' : undefined} aria-pressed={c.saved} aria-label={c.saved ? `Remove “${c.title}” from saved` : `Save “${c.title}”`} onClick={() => run(() => setSavedAction(c.id, !c.saved))}>
              <IconStar />
            </button>
            <button type="button" className="dz-icon-btn" aria-label={c.archived ? `Restore “${c.title}”` : `Archive “${c.title}”`} title={c.archived ? 'Restore' : 'Archive'} onClick={() => run(() => setArchivedAction(c.id, !c.archived))}>
              <IconArchive />
            </button>
            <form action={deleteConversationAction}>
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="back" value="/app/intelligence" />
              <ConfirmButton message={`Delete “${c.title}” and all its messages? This can’t be undone.`} className="dz-icon-btn" label={`Delete “${c.title}”`}>
                <IconTrash />
              </ConfirmButton>
            </form>
          </div>
        </li>
      ))}
    </ul>
  );
}
