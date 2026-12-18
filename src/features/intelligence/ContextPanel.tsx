'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { FileLink } from '@/features/assets/FileLink';
import { IconClose } from '@/ui/Icons';
import { setConversationProjectAction } from './actions';
import type { ContextSummary } from './context';

type Props = {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  context: ContextSummary;
  useBrain: boolean;
  project: { id: string; name: string } | null;
  projects: { id: string; name: string }[];
  files: { id: string; name: string; mimeType: string; size: number }[];
  sources: { title: string; url: string }[];
};

/**
 * What this conversation is working with. Sections appear only when they have
 * something to show; the Business Brain and project are always relevant.
 */
export function ContextPanel({ open, onClose, conversationId, context, useBrain, project, projects, files, sources }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [projectId, setProjectId] = useState(project?.id ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setProjectId(project?.id ?? ''), [project?.id]);

  const uniqueSources = sources.filter((s, i) => sources.findIndex((x) => x.url === s.url) === i);
  const uniqueFiles = files.filter((f, i) => files.findIndex((x) => x.id === f.id) === i);

  return (
    <>
      <div className="dz-panel__scrim" data-open={open ? '' : undefined} onClick={onClose} aria-hidden="true" />
      <aside className="dz-panel" data-open={open ? '' : undefined} aria-label="Conversation context" aria-hidden={!open} inert={!open}>
        <header className="dz-panel__head">
          <h2>Context</h2>
          <button type="button" className="dz-icon-btn" onClick={onClose} aria-label="Close context">
            <IconClose />
          </button>
        </header>
        <div className="dz-panel__body">
          <section className="dz-panel__section">
            <h3>Business Brain</h3>
            <p className="dz-panel__lead">{useBrain ? 'DAZUVO reads these stored facts with every message in this conversation.' : 'Switched off for this conversation. Turn it on in the message box.'}</p>
            <ul className="dz-brain" role="list">
              {context.sections.map((s) => (
                <li key={s.key} data-on={useBrain && s.filled ? '' : undefined}>
                  <span className="dz-tick" data-on={useBrain && s.filled ? '' : undefined} aria-hidden="true" />
                  <span className="dz-brain__label">{s.label}</span>
                  <span className="dz-brain__count">
                    {s.done}/{s.total}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="dz-facts">
              {context.businessName && (
                <>
                  <dt>Business</dt>
                  <dd>{context.businessName}</dd>
                </>
              )}
              {context.offerings.length > 0 && (
                <>
                  <dt>Offerings</dt>
                  <dd>{context.offerings.join(', ')}</dd>
                </>
              )}
              {context.primaryAudience && (
                <>
                  <dt>Primary audience</dt>
                  <dd>{context.primaryAudience}</dd>
                </>
              )}
              {context.voice && (
                <>
                  <dt>Voice</dt>
                  <dd>{context.voice}</dd>
                </>
              )}
              {context.objectives.length > 0 && (
                <>
                  <dt>Objectives</dt>
                  <dd>{context.objectives.join(', ')}</dd>
                </>
              )}
            </dl>
            <a className="link small" href="/app/brain">
              {context.percent === 0 ? 'Fill in the Business Brain' : 'Edit the Business Brain'}
            </a>
          </section>

          <section className="dz-panel__section">
            <h3>Project</h3>
            {projects.length === 0 && !project ? (
              <p className="dz-panel__lead">
                No projects yet.{' '}
                <a className="link" href="/app/projects?new=1">
                  Create one
                </a>{' '}
                to keep related conversations together.
              </p>
            ) : (
              <>
                <label className="sr-only" htmlFor="dz-project">
                  Project
                </label>
                <select
                  id="dz-project"
                  className="input"
                  value={projectId}
                  disabled={pending}
                  onChange={(e) => {
                    const next = e.target.value;
                    setProjectId(next);
                    setError(null);
                    start(async () => {
                      const r = await setConversationProjectAction(conversationId, next || null);
                      if (!r.ok) setError(r.message);
                      router.refresh();
                    });
                  }}
                >
                  <option value="">Not linked to a project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {project && (
                  <a className="link small" href={`/app/projects/${project.id}`}>
                    Open {project.name}
                  </a>
                )}
                {error && (
                  <p className="field__error" role="alert">
                    {error}
                  </p>
                )}
              </>
            )}
          </section>

          {uniqueFiles.length > 0 && (
            <section className="dz-panel__section">
              <h3>Files in this conversation</h3>
              <ul className="dz-panel__list" role="list">
                {uniqueFiles.map((f) => (
                  <li key={f.id}>
                    <span className="dz-ellipsis">{f.name}</span>
                    <FileLink assetId={f.id} className="dz-action" />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {uniqueSources.length > 0 && (
            <section className="dz-panel__section">
              <h3>Sources</h3>
              <ol className="dz-panel__list dz-panel__list--sources">
                {uniqueSources.map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="dz-ellipsis">
                      {s.title}
                    </a>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </aside>
    </>
  );
}
