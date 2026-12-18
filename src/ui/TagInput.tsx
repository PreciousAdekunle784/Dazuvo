'use client';

import { useEffect, useRef, useState } from 'react';

export type Tag = { id?: string; label: string };

/**
 * Editable list of short labels, with optional suggestions. Writes hidden
 * "id|label" inputs and fires an input event so autosave notices changes.
 */
export function TagInput({
  name,
  initial,
  suggestions = [],
  placeholder = 'Type and press Enter',
  max = 30,
  label,
  id,
}: {
  name: string;
  initial: Tag[];
  suggestions?: string[];
  placeholder?: string;
  max?: number;
  label: string;
  id: string;
}) {
  const [tags, setTags] = useState<Tag[]>(initial);
  const [draft, setDraft] = useState('');
  const marker = useRef<HTMLInputElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    marker.current?.dispatchEvent(new Event('input', { bubbles: true }));
  }, [tags]);

  const has = (l: string) => tags.some((t) => t.label.toLowerCase() === l.toLowerCase());
  const add = (l: string) => {
    const v = l.trim().slice(0, 120);
    if (!v || has(v) || tags.length >= max) return;
    setTags((t) => [...t, { label: v }]);
  };
  const remove = (l: string) => setTags((t) => t.filter((x) => x.label !== l));
  const toggle = (l: string) => (has(l) ? setTags((t) => t.filter((x) => x.label.toLowerCase() !== l.toLowerCase())) : add(l));

  return (
    <div className="tags">
      <input ref={marker} type="hidden" data-marker="" />
      {tags.map((t) => (
        <input key={t.label} type="hidden" name={name} value={`${t.id ?? ''}|${t.label}`} />
      ))}
      {suggestions.length > 0 && (
        <div className="chips" role="group" aria-label={`${label} suggestions`}>
          {suggestions.map((s) => (
            <button type="button" key={s} className="chip" aria-pressed={has(s)} onClick={() => toggle(s)} data-on={has(s) ? '' : undefined}>
              {s}
            </button>
          ))}
        </div>
      )}
      {tags.filter((t) => !suggestions.some((s) => s.toLowerCase() === t.label.toLowerCase())).length > 0 && (
        <ul className="chips" role="list" aria-label={`Your ${label.toLowerCase()}`}>
          {tags
            .filter((t) => !suggestions.some((s) => s.toLowerCase() === t.label.toLowerCase()))
            .map((t) => (
              <li key={t.label} className="chip" data-on="">
                {t.label}
                <button type="button" className="chip__x" onClick={() => remove(t.label)} aria-label={`Remove ${t.label}`}>
                  ×
                </button>
              </li>
            ))}
        </ul>
      )}
      <div className="tags__add">
        <input
          id={id}
          className="input"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add(draft);
              setDraft('');
            }
          }}
          maxLength={120}
          disabled={tags.length >= max}
          data-autosave-ignore=""
        />
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => {
            add(draft);
            setDraft('');
          }}
          disabled={!draft.trim()}
        >
          Add
        </button>
      </div>
    </div>
  );
}
