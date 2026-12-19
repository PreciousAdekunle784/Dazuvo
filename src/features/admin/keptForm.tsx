'use client';

import { useActionState, useTransition } from 'react';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';

/**
 * A form submitted by hand rather than through its action, so a refused save
 * keeps everything as typed (a form action resets the fields).
 */
export function useKeptForm(save: (s: ActionState, fd: FormData) => Promise<ActionState>) {
  const [state, action] = useActionState<ActionState, FormData>(save, {});
  const [pending, start] = useTransition();
  const onSubmit = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    start(() => action(fd));
  };
  return { state, pending, onSubmit };
}

export function Save({ pending, className, children }: { pending: boolean; className: string; children: string }) {
  return (
    <div>
      <button type="submit" className={className} disabled={pending} aria-busy={pending || undefined}>
        {pending ? 'Saving…' : children}
      </button>
    </div>
  );
}

export function Result({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>;
}
