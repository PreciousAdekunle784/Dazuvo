'use client';

import { useEffect, useRef, useState } from 'react';
import { IconClose, IconCopy, IconUpload } from '@/ui/Icons';
import { Markdown, outline } from './Markdown';
import type { MessageView } from './queries';

/**
 * A long reply, read as a document: outline, full-width reading column,
 * copy and Markdown export. Beside the thread on wide screens, full screen on
 * small ones.
 */
export function DocumentView({ title, message, onClose }: { title: string; message: MessageView; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const headings = outline(message.content);

  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const download = () => {
    const blob = new Blob([message.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'dazuvo-document'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const jump = (i: number) => {
    const h = body.current?.querySelectorAll('h2, h3')[i] as HTMLElement | undefined;
    h?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <aside className="dz-doc" ref={ref} tabIndex={-1} aria-label="Document view">
      <header className="dz-doc__head">
        <div className="dz-doc__meta">
          <p className="dz-turn__label">Document</p>
          <h2 className="dz-doc__title">{title}</h2>
        </div>
        <div className="dz-doc__tools">
          <button
            type="button"
            className="dz-action"
            onClick={async () => {
              await navigator.clipboard.writeText(message.content).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
          >
            <IconCopy /> {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" className="dz-action" onClick={download}>
            <IconUpload style={{ transform: 'rotate(180deg)' }} /> Export .md
          </button>
          <button type="button" className="dz-icon-btn" onClick={onClose} aria-label="Close document">
            <IconClose />
          </button>
        </div>
      </header>
      <div className="dz-doc__scroll">
        {headings.length > 1 && (
          <nav className="dz-doc__outline" aria-label="Sections">
            <p className="dz-turn__label">Contents</p>
            <ol>
              {headings.map((h, i) => (
                <li key={`${h}-${i}`}>
                  <button type="button" onClick={() => jump(i)}>
                    {h}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        )}
        <div className="dz-prose dz-prose--doc" ref={body}>
          <Markdown text={message.content} />
          {message.sources.length > 0 && (
            <section className="dz-doc__sources" aria-label="Sources">
              <h3>Sources</h3>
              <ol>
                {message.sources.map((s, i) => (
                  <li key={`${s.url}-${i}`}>
                    <a href={s.url} target="_blank" rel="noopener noreferrer nofollow">
                      {s.title}
                    </a>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </div>
    </aside>
  );
}
