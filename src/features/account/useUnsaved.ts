'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

function snapshot(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form).entries()].filter(([, v]) => typeof v === 'string'));
}

/**
 * Tracks whether a form differs from what was last saved, and asks before the
 * page is left with unsaved changes. Call `saved()` after the server confirms.
 */
export function useUnsaved(form: RefObject<HTMLFormElement | null>) {
  const base = useRef<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const f = form.current;
    if (!f) return;
    base.current = snapshot(f);
    // Marks the form as interactive (its scripts have loaded), for tests and styling.
    f.dataset.ready = '';
    const check = () => setDirty(snapshot(f) !== base.current);
    f.addEventListener('input', check);
    f.addEventListener('change', check);
    return () => {
      f.removeEventListener('input', check);
      f.removeEventListener('change', check);
    };
  }, [form]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const saved = useCallback(() => {
    if (form.current) base.current = snapshot(form.current);
    setDirty(false);
  }, [form]);

  return { dirty, saved };
}

/** “Unsaved changes” / “Saved” beside a form's button. */
export function saveStateText(dirty: boolean, justSaved: boolean) {
  return dirty ? 'Unsaved changes' : justSaved ? 'Saved' : '';
}
