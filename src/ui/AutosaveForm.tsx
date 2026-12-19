'use client';

import { createContext, useActionState, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import type { ActionState } from '@/lib/validation';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
const Ctx = createContext<{ errors: Record<string, string> }>({ errors: {} });
export const useFormErrors = () => useContext(Ctx).errors;

/**
 * A form that saves itself 900 ms after the last edit, and also submits
 * normally for explicit actions (Continue, Finish later). Fields marked
 * data-autosave-ignore don't trigger saves.
 */
export function AutosaveForm({
  action,
  children,
  className = 'form',
  hidden,
  footer,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
  hidden?: Record<string, string>;
  footer?: (status: ReactNode) => ReactNode;
}) {
  const [state, formAction] = useActionState(action, {});
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [autoErrors, setAutoErrors] = useState<Record<string, string>>({});
  const [, startTransition] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(() => {
    const form = ref.current;
    if (!form) return;
    const fd = new FormData(form);
    fd.set('intent', 'autosave');
    setSaveState('saving');
    startTransition(async () => {
      try {
        const res = await action({}, fd);
        setAutoErrors(res.errors ?? {});
        setSaveState(res.ok ? 'saved' : 'error');
      } catch {
        setSaveState('error');
      }
    });
  }, [action]);

  // Marks the form as interactive once React has attached its handlers.
  useEffect(() => {
    if (ref.current) ref.current.dataset.ready = '';
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const onInput = (e: React.FormEvent<HTMLFormElement>) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-autosave-ignore]')) return;
    if (timer.current) clearTimeout(timer.current);
    setSaveState('idle');
    timer.current = setTimeout(save, 900);
  };

  const errors = { ...autoErrors, ...(state.errors ?? {}) };
  const label =
    saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : saveState === 'error' ? (Object.keys(autoErrors).length ? 'Not saved — check the highlighted fields' : 'Not saved — check your connection') : 'Changes save automatically';

  const status = (
    <span className="saving" data-state={saveState} role="status" aria-live="polite">
      {label}
    </span>
  );

  return (
    <Ctx.Provider value={{ errors }}>
      <form ref={ref} action={formAction} className={className} onInput={onInput} onChange={onInput} noValidate>
        {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {state.message && (
          <div className="notice notice--error" role="alert">
            <span className="notice__dot" aria-hidden="true" />
            <div>{state.message}</div>
          </div>
        )}
        {children}
        {footer ? footer(status) : status}
      </form>
    </Ctx.Provider>
  );
}
